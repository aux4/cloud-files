import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {filesConnection,serviceUrl,serviceRequest,serviceJson} from '../package/lib/files-connection.mjs';

test('connection selection is explicit and rejects unsafe or incomplete destinations', () => {
  assert.deepEqual(filesConnection({}), {backend:'local', managed:false});
  assert.deepEqual(filesConnection({FILES_BACKEND:'cloud',FILES_SERVICE_URL:'https://files.example.test/'}),{backend:'cloud',managed:false,url:'https://files.example.test'});
  assert.equal(filesConnection({AUX4_CLOUD_SCOPE:'scope-a',AUX4_CLOUD_API_URL:'https://api.example.test'}).managed, true);
  for(const config of [{FILES_BACKEND:'wrong'},{FILES_BACKEND:'cloud'},{FILES_BACKEND:'cloud',FILES_SERVICE_URL:'http://files.example.test'}]) assert.throws(()=>filesConnection(config));
  for(const url of ['https://user:password@example.test','https://files.example.test/?token=x','https://files.example.test/#x','file:///tmp/files']) assert.throws(()=>serviceUrl(url));
  assert.equal(serviceUrl('http://127.0.0.1:9999'),'http://127.0.0.1:9999');
});

test('remote transport requires delegated identity, bounds responses and refuses redirects', async () => {
  const requests=[];
  const server=createServer((req,res)=>{
    requests.push({path:req.url,authorization:req.headers.authorization});
    if(req.url==='/redirect'){res.writeHead(302,{Location:'/unexpected'});return res.end();}
    if(req.url==='/large')return res.end('x'.repeat(2000));
    if(req.url==='/denied'){res.writeHead(403);return res.end('{"secret":"internal"}');}
    if(req.url==='/allowance'){res.writeHead(429, {'content-type':'application/json'});return res.end('{"error":"This scope has reached its shared download allowance."}');}
    res.setHeader('content-type','application/json');res.end('{"ok":true}');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
  try {
    await assert.rejects(serviceRequest(base,'/',{token:''}),/signed-in user/);assert.equal(requests.length,0);
    assert.deepEqual(await serviceJson(base,'/',{token:'delegated-test',body:{channelId:'room'}}),{ok:true});
    assert.equal(requests[0].authorization,'Bearer delegated-test');
    await assert.rejects(serviceRequest(base,'/redirect',{token:'delegated-test'}));assert.ok(!requests.some(r=>r.path==='/unexpected'));
    await assert.rejects(serviceRequest(base,'/large',{token:'delegated-test',maxBytes:100}),/size limit/);
    await assert.rejects(serviceRequest(base,'/denied',{token:'delegated-test'}),/access denied/);
    await assert.rejects(serviceRequest(base,'/allowance',{token:'delegated-test'}),/shared download allowance/);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('Files rejects a Chat authorization response for a different user', async () => {
  const {channelFilesService}=await import('../package/lib/channel-files-service.mjs');
  const server=createServer((req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({authorized:true,channelId:'room',userId:'different-user'}));});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const keys=['FILES_BACKEND','FILES_CHAT_SERVICE_URL','AUX4_ACCESS_TOKEN'];const saved=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  Object.assign(process.env,{FILES_BACKEND:'local',FILES_CHAT_SERVICE_URL:`http://127.0.0.1:${server.address().port}`,AUX4_ACCESS_TOKEN:'test-token'});
  try {
    const store=await channelFilesService('/tmp/security-test-unused');
    await assert.rejects(store.upload({principal:{sub:'alice'},channelId:'room',name:'test.txt',data:Buffer.from('private').toString('base64')}),/not found|no longer/);
  } finally {for(const [key,value] of Object.entries(saved))if(value===undefined)delete process.env[key];else process.env[key]=value;await new Promise(resolve=>server.close(resolve));}
});

test('managed Cloud local attachment stores fail closed for unmetered downloads', async () => {
  const { channelFilesService } = await import('../package/lib/channel-files-service.mjs');
  const saved = Object.fromEntries(['FILES_BACKEND', 'FILES_CHAT_SERVICE_URL', 'AUX4_CLOUD_SCOPE', 'AUX4_CLOUD_API_URL'].map(key => [key, process.env[key]]));
  Object.assign(process.env, {
    FILES_BACKEND: 'local',
    FILES_CHAT_SERVICE_URL: 'http://127.0.0.1:9',
    AUX4_CLOUD_SCOPE: 'scope-a',
    AUX4_CLOUD_API_URL: 'https://api.example.test'
  });
  try {
    const store = await channelFilesService('/tmp/security-test-unused');
    await assert.rejects(store.download({ principal: { sub: 'alice' }, channelId: 'room', id: '00000000-0000-4000-8000-000000000000' }), /metered Files service/);
  } finally {
    for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test('personal download surfaces the server-owned allowance decision', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  const server = createServer((_req, res) => {
    res.writeHead(429, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'This scope has reached its shared download allowance.' }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const script = new URL('../package/lib/cloud-files-app.mjs', import.meta.url).pathname;
  try {
    const result = JSON.parse((await run('node', [script, 'download', JSON.stringify({ sub: 'alice' }), 'docs/report.pdf'], {
      env: { ...process.env, AUX4_CLOUD_API_URL: `http://127.0.0.1:${server.address().port}`, AUX4_CLOUD_SCOPE: 'scope-a', AUX4_ACCESS_TOKEN: 'delegated-test' }
    })).stdout);
    assert.equal(result.statusCode, 429);
    assert.equal(JSON.parse(result.body).error, 'This scope has reached its shared download allowance.');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('personal download forwards a bounded Range and response range headers', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  let receivedRange;
  let receivedAccept;
  const server = createServer((req, res) => {
    receivedRange = req.headers.range;
    receivedAccept = req.headers.accept;
    res.writeHead(206, { 'content-type': 'application/octet-stream', 'content-range': 'bytes 0-2/6', 'content-length': '3', 'accept-ranges': 'bytes' });
    res.end('abc');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const script = new URL('../package/lib/cloud-files-app.mjs', import.meta.url).pathname;
  try {
    const result = JSON.parse((await run('node', [script, 'download', JSON.stringify({ sub: 'alice' }), 'docs/report.bin', JSON.stringify({ Range: 'bytes=0-2' })], {
      env: { ...process.env, AUX4_CLOUD_API_URL: `http://127.0.0.1:${server.address().port}`, AUX4_CLOUD_SCOPE: 'scope-a', AUX4_ACCESS_TOKEN: 'delegated-test' }
    })).stdout);
    assert.equal(receivedRange, 'bytes=0-2');
    assert.equal(receivedAccept, 'application/octet-stream');
    assert.equal(result.statusCode, 206);
    assert.equal(result.headers['content-range'], 'bytes 0-2/6');
    assert.equal(result.body, Buffer.from('abc').toString('base64'));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('personal download preserves a version conflict status envelope', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  const server = createServer((_req, res) => {
    res.writeHead(412, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'File changed while downloading.' }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const script = new URL('../package/lib/cloud-files-app.mjs', import.meta.url).pathname;
  try {
    const result = JSON.parse((await run('node', [script, 'download', JSON.stringify({ sub: 'alice' }), 'docs/report.bin', JSON.stringify({ Range: 'bytes=0-2', 'If-Match': '"old"' })], {
      env: { ...process.env, AUX4_CLOUD_API_URL: `http://127.0.0.1:${server.address().port}`, AUX4_CLOUD_SCOPE: 'scope-a', AUX4_ACCESS_TOKEN: 'delegated-test' }
    })).stdout);
    assert.equal(result.statusCode, 412);
    assert.equal(JSON.parse(result.body).error, 'File changed while downloading.');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('personal download rejects malformed or multi-range requests before transport', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  const script = new URL('../package/lib/cloud-files-app.mjs', import.meta.url).pathname;
  const result = JSON.parse((await run('node', [script, 'download', JSON.stringify({ sub: 'alice' }), 'docs/report.bin', JSON.stringify({ Range: 'bytes=0-2,4-5' })], {
    env: { ...process.env, AUX4_CLOUD_API_URL: 'http://127.0.0.1:9', AUX4_CLOUD_SCOPE: 'scope-a', AUX4_ACCESS_TOKEN: 'delegated-test' }
  })).stdout);
  assert.equal(result.statusCode, 400);
  assert.equal(JSON.parse(result.body).error, 'Invalid range header');
});
