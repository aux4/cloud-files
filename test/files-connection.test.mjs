import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {filesConnection,serviceUrl,serviceRequest,serviceJson} from '../package/lib/files-connection.mjs';

test('connection selection is explicit and rejects unsafe or incomplete destinations', () => {
  assert.deepEqual(filesConnection({}), {backend:'local', managed:false});
  assert.deepEqual(filesConnection({FILES_BACKEND:'cloud',FILES_SERVICE_URL:'https://files.example.test/'}),{backend:'cloud',managed:false,url:'https://files.example.test'});
  assert.deepEqual(filesConnection({AUX4_CLOUD_SCOPE:'scope-a',AUX4_CLOUD_API_URL:'https://api.aux4.cloud'}), {backend:'local',managed:true,apiUrl:'https://api.aux4.cloud',channelAdmissionUrl:'https://api.aux4.cloud/v1/scope-a/files/channel-downloads'});
  for(const config of [{FILES_BACKEND:'wrong'},{FILES_BACKEND:'cloud'},{FILES_BACKEND:'cloud',FILES_SERVICE_URL:'http://files.example.test'}]) assert.throws(()=>filesConnection(config));
  for(const url of ['https://user:password@example.test','https://files.example.test/?token=x','https://files.example.test/#x','file:///tmp/files']) assert.throws(()=>serviceUrl(url));
  assert.equal(serviceUrl('http://127.0.0.1:9999'),'http://127.0.0.1:9999');
});

test('managed channel admission uses only the trusted machine key and preserves allowance denial', async () => {
  const { admitChannelDownload } = await import('../package/lib/files-connection.mjs');
  const requests = [];
  const server = createServer((req, res) => {
    let body = ''; req.on('data', chunk => body += chunk); req.on('end', () => {
      requests.push({authorization:req.headers.authorization, machineKey:req.headers['x-aux4-machine-key'], body:JSON.parse(body)});
      res.writeHead(200, {'content-type':'application/json'}); res.end('{"admitted":true,"bytes":5,"period":"2026-12","resetsAt":"2027-01-01T00:00:00.000Z"}');
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const saved = Object.fromEntries(['AUX4_CLOUD_SCOPE','CLOUD_SYNC_TOKEN','AUX4_ACCESS_TOKEN','AUX4_CLOUD_CHANNEL_PROOF','AUX4_CLOUD_DEPLOY_ID','AUX4_CLOUD_TEST_MODE'].map(key => [key, process.env[key]]));
  Object.assign(process.env, {AUX4_CLOUD_SCOPE:'scope-a', CLOUD_SYNC_TOKEN:'machine-key', AUX4_ACCESS_TOKEN:'human-must-not-forward', AUX4_CLOUD_CHANNEL_PROOF:'revision-proof', AUX4_CLOUD_DEPLOY_ID:'11111111-1111-4111-8111-111111111111', AUX4_CLOUD_TEST_MODE:'1'});
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    await admitChannelDownload({managed:true, apiUrl:base, channelAdmissionUrl:`${base}/v1/scope-a/files/channel-downloads`}, {channelId:'room', attachmentId:'attachment', bytes:5, sha256:'a'.repeat(64), userId:'alice'});
    assert.deepEqual(requests[0], {authorization:'Bearer human-must-not-forward', machineKey:'machine-key', body:{bytes:5}});
  } finally { for (const [key,value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value; await new Promise(resolve => server.close(resolve)); }
});

test('managed channel admission preserves HTTP 429 without releasing content', async () => {
  const { admitChannelDownload } = await import('../package/lib/files-connection.mjs');
  const server = createServer((_req, res) => { res.writeHead(429, {'content-type':'application/json'}); res.end('{"error":"allowance exhausted"}'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const saved = Object.fromEntries(['AUX4_CLOUD_SCOPE','CLOUD_SYNC_TOKEN','AUX4_ACCESS_TOKEN','AUX4_CLOUD_CHANNEL_PROOF','AUX4_CLOUD_DEPLOY_ID','AUX4_CLOUD_TEST_MODE'].map(key => [key, process.env[key]]));
  Object.assign(process.env, {AUX4_CLOUD_SCOPE:'scope-a', CLOUD_SYNC_TOKEN:'machine-key', AUX4_ACCESS_TOKEN:'human-key', AUX4_CLOUD_CHANNEL_PROOF:'revision-proof', AUX4_CLOUD_DEPLOY_ID:'11111111-1111-4111-8111-111111111111', AUX4_CLOUD_TEST_MODE:'1'});
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    await assert.rejects(admitChannelDownload({managed:true,apiUrl:base,channelAdmissionUrl:`${base}/v1/scope-a/files/channel-downloads`}, {channelId:'room',attachmentId:'id',bytes:1,sha256:'a'.repeat(64),userId:'alice'}), error => error.statusCode === 429 && error.publicMessage === 'allowance exhausted');
  } finally { for (const [key,value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value; await new Promise(resolve => server.close(resolve)); }
});

test('actual channel route admits after Chat authorization and preserves 429 for browser/preview callers', async () => {
  const {createAttachmentStore} = await import('../package/lib/channel-attachments.mjs');
  const {channelFilesAction} = await import('../package/lib/channel-files-cli.mjs');
  const root = await mkdtemp(join(tmpdir(), 'files-route-'));
  const chat = createServer((req, res) => { let body=''; req.on('data', c => body += c); req.on('end', () => { res.setHeader('content-type','application/json'); res.end(JSON.stringify({authorized:true,channelId:'room',userId:'alice'})); }); });
  const admission = createServer((_req, res) => { res.writeHead(429, {'content-type':'application/json'}); res.end('{"error":"allowance exhausted"}'); });
  await Promise.all([new Promise(resolve => chat.listen(0,'127.0.0.1',resolve)), new Promise(resolve => admission.listen(0,'127.0.0.1',resolve))]);
  const saved = Object.fromEntries(['FILES_BACKEND','FILES_CHAT_SERVICE_URL','FILES_ATTACHMENTS_ROOT','AUX4_ACCESS_TOKEN','AUX4_CLOUD_SCOPE','AUX4_CLOUD_API_URL','CLOUD_SYNC_TOKEN','AUX4_CLOUD_CHANNEL_PROOF','AUX4_CLOUD_DEPLOY_ID','AUX4_CLOUD_TEST_MODE'].map(key => [key, process.env[key]]));
  try {
    const chatUrl=`http://127.0.0.1:${chat.address().port}`, admissionUrl=`http://127.0.0.1:${admission.address().port}`;
    Object.assign(process.env,{FILES_BACKEND:'local',FILES_CHAT_SERVICE_URL:chatUrl,FILES_ATTACHMENTS_ROOT:root,AUX4_ACCESS_TOKEN:'human',AUX4_CLOUD_SCOPE:'scope-a',AUX4_CLOUD_API_URL:admissionUrl,CLOUD_SYNC_TOKEN:'machine',AUX4_CLOUD_CHANNEL_PROOF:'revision-proof',AUX4_CLOUD_DEPLOY_ID:'11111111-1111-4111-8111-111111111111',AUX4_CLOUD_TEST_MODE:'1'});
    const fixture = createAttachmentStore({root, authorize: async ({channelId}) => ({authorized:true,channelId})});
    const uploaded = await fixture.upload({principal:{sub:'alice'},channelId:'room',name:'note.txt',data:Buffer.from('hello').toString('base64')});
    const result = await channelFilesAction('download', JSON.stringify({sub:'alice'}), '{}', JSON.stringify({channelId:'room',id:uploaded.id}), root, '{}');
    assert.equal(result.statusCode,429);
    assert.equal(JSON.parse(result.body).error,'allowance exhausted');
    assert.equal(result.isBase64Encoded,undefined);
  } finally {
    for (const [key,value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key]=value;
    await Promise.all([new Promise(resolve => chat.close(resolve)),new Promise(resolve => admission.close(resolve))]);
  }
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
  const { admitChannelDownload } = await import('../package/lib/files-connection.mjs');
  const saved = process.env.AUX4_CLOUD_SCOPE;
  process.env.AUX4_CLOUD_SCOPE = 'scope-a';
  try { await assert.rejects(admitChannelDownload({managed:true, apiUrl:'https://api.aux4.cloud', channelAdmissionUrl:'https://api.aux4.cloud/v1/scope-a/files/channel-downloads'}, {channelId:'room',attachmentId:'id',bytes:1,sha256:'a'.repeat(64),userId:'alice'}), /trusted metered Files binding/); }
  finally { if (saved === undefined) delete process.env.AUX4_CLOUD_SCOPE; else process.env.AUX4_CLOUD_SCOPE = saved; }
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
