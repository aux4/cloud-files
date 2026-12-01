// Connection settings are trusted server configuration, never browser parameters.
export function serviceUrl(value) {
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash) throw new Error('Files connections require an HTTPS service URL.');
  return url.href.replace(/\/$/, '');
}
export function filesConnection(env = process.env) {
  const backend = env.FILES_BACKEND || 'local';
  if (!['local','cloud'].includes(backend)) throw new Error('FILES_BACKEND must be local or cloud.');
  const managed = typeof env.AUX4_CLOUD_SCOPE === 'string' && env.AUX4_CLOUD_SCOPE.trim() !== '' &&
    typeof env.AUX4_CLOUD_API_URL === 'string' && env.AUX4_CLOUD_API_URL.trim() !== '';
  const apiUrl = managed ? serviceUrl(env.AUX4_CLOUD_API_URL) : null;
  const apiHost = apiUrl ? new URL(apiUrl).hostname : '';
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(apiHost);
  if (managed && !loopback && !['api.aux4.cloud', 'dev.api.aux4.cloud'].includes(apiHost)) throw new Error('Cloud API destination is not an approved aux4 Cloud host.');
  const channelAdmissionUrl = managed ? `${apiUrl}/v1/${encodeURIComponent(env.AUX4_CLOUD_SCOPE.trim())}/files/channel-downloads` : null;
  return { backend, managed, ...(apiUrl ? {apiUrl} : {}), ...(channelAdmissionUrl ? {channelAdmissionUrl} : {}), ...(backend === 'cloud' ? {url:serviceUrl(env.FILES_SERVICE_URL)} : {}), ...(env.FILES_CHAT_SERVICE_URL ? {chatUrl:serviceUrl(env.FILES_CHAT_SERVICE_URL)} : {}) };
}
export async function admitChannelDownload(connection, {channelId, attachmentId, bytes, sha256, userId} = {}) {
  const host = connection?.apiUrl ? new URL(connection.apiUrl).hostname : '';
  const loopbackTest = ['localhost','127.0.0.1','[::1]'].includes(host) && process.env.AUX4_CLOUD_TEST_MODE === '1';
  if (!connection?.managed || !connection.channelAdmissionUrl || !connection.apiUrl || (!['api.aux4.cloud','dev.api.aux4.cloud'].includes(host) && !loopbackTest) || !process.env.CLOUD_SYNC_TOKEN || !process.env.AUX4_ACCESS_TOKEN || !process.env.AUX4_CLOUD_CHANNEL_PROOF || !process.env.AUX4_CLOUD_DEPLOY_ID) {
    const e = new Error('Cloud-managed channel downloads require a trusted metered Files binding.'); e.statusCode = 503; e.publicMessage = 'Channel attachment downloads are temporarily unavailable.'; throw e;
  }
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(sha256)) {
    const e = new Error('Invalid channel admission payload.'); e.statusCode = 500; e.publicMessage = 'Channel attachment downloads are temporarily unavailable.'; throw e;
  }
  let response;
  try {
    response = await fetch(connection.channelAdmissionUrl, {method:'POST', headers:{'Content-Type':'application/json','Accept':'application/json','Authorization':`Bearer ${process.env.AUX4_ACCESS_TOKEN}`,'X-Aux4-Machine-Key':process.env.CLOUD_SYNC_TOKEN,'X-Aux4-Channel-Proof':process.env.AUX4_CLOUD_CHANNEL_PROOF,'X-Aux4-Deploy-Id':process.env.AUX4_CLOUD_DEPLOY_ID}, body:JSON.stringify({bytes}), redirect:'error', cache:'no-store', signal:AbortSignal.timeout(12000)});
  } catch { const e = new Error('Cloud channel admission is unavailable.'); e.statusCode = 503; e.publicMessage = 'Channel attachment downloads are temporarily unavailable.'; throw e; }
  let detail = null; try { const parsed = await response.clone().json(); detail = typeof parsed?.error === 'string' ? parsed.error : null; } catch {}
  if (!response.ok) {
    const e = new Error(detail || 'Cloud channel admission denied.'); e.statusCode = [400,401,403,404,409,412,429].includes(response.status) ? response.status : 503;
    e.publicMessage = e.statusCode === 429 ? (detail || 'This scope has reached its shared download allowance.') : e.statusCode === 412 ? (detail || 'The file changed while downloading.') : 'Channel attachment downloads are temporarily unavailable.'; throw e;
  }
  try {
    const result = await response.json();
    const reset = typeof result?.resetsAt === 'string' ? new Date(result.resetsAt) : null;
    const expectedPeriod = reset && !Number.isNaN(reset.valueOf()) && reset.getUTCDate() === 1 && reset.getUTCHours() === 0 && reset.getUTCMinutes() === 0 && reset.getUTCSeconds() === 0 && reset.getUTCMilliseconds() === 0
      ? `${reset.getUTCFullYear() - (reset.getUTCMonth() === 0 ? 1 : 0)}-${String(reset.getUTCMonth() === 0 ? 12 : reset.getUTCMonth()).padStart(2, '0')}` : null;
    if (!result || result.admitted !== true || result.bytes !== bytes || typeof result.period !== 'string' || !/^\d{4}-\d{2}$/u.test(result.period) || result.period !== expectedPeriod || !reset || Number.isNaN(reset.valueOf()) || reset <= new Date()) throw new Error('Invalid admission response');
    return result;
  }
  catch { const e = new Error('Invalid Cloud channel admission response.'); e.statusCode = 503; e.publicMessage = 'Channel attachment downloads are temporarily unavailable.'; throw e; }
}
export async function serviceRequest(base, path, {body, method = 'POST', maxBytes = 1048576, token = process.env.AUX4_ACCESS_TOKEN, timeout = 12000} = {}) {
  if (!token || typeof token !== 'string') throw new Error('The signed-in user token is required for remote Files.');
  const response = await fetch(`${serviceUrl(base)}${path}`, {
    method, headers: {Authorization:`Bearer ${token}`, ...(body instanceof FormData ? {} : body === undefined ? {} : {'Content-Type':'application/json'})},
    ...(body === undefined ? {} : {body:body instanceof FormData ? body : JSON.stringify(body)}),
    redirect:'error', signal:AbortSignal.timeout(timeout), cache:'no-store',
  });
  if (!response.ok) {
    let detail = null;
    try {
      const text = await response.clone().text();
      const parsed = text ? JSON.parse(text) : null;
      detail = parsed && typeof parsed.error === 'string' ? parsed.error : null;
    } catch {}
    await response.body?.cancel();
    if (response.status === 429) {
      throw new Error(detail || 'This scope has reached its shared download allowance. Downloads resume when the allowance resets.');
    }
    throw new Error(response.status === 401 || response.status === 403 ? 'File unavailable or conversation access denied.' : 'Files service is unavailable.');
  }
  const reader = response.body?.getReader(); const chunks = []; let size = 0;
  if (reader) while (true) {
    const {value,done} = await reader.read(); if (done) break;
    size += value.length; if (size > maxBytes) { await reader.cancel(); throw new Error('Files response exceeded its size limit.'); }
    chunks.push(value);
  }
  return {bytes:Buffer.concat(chunks),headers:response.headers};
}
export async function serviceJson(base, path, options) {
  const {bytes} = await serviceRequest(base,path,options);
  let result; try { result = JSON.parse(bytes.toString('utf8')); } catch { throw new Error('Invalid Files service response.'); }
  if (!result || result.error || (result.statusCode && result.statusCode >= 400)) throw new Error('File unavailable or conversation access denied.');
  return result;
}
export function createRemoteAttachmentStore(url) {
  const endpoint = '/api/apps/files';
  return {
    async upload({channelId,name,type,data}) {
      const bytes = Buffer.from(data, 'base64');
      if (!bytes.length || bytes.length > 6291456) throw new Error('File is empty or exceeds the upload limit.');
      const body = new FormData(); body.append('channelId',channelId); body.append('file',new Blob([bytes],{type}),name);
      return serviceJson(url,`${endpoint}/channel-attachments`,{body});
    },
    resolve({channelId,attachments}) { return serviceJson(url,`${endpoint}/channel-resolve`,{body:{channelId,attachments}}); },
    async list({channelId}) { const result = await serviceJson(url,`${endpoint}/channel-browse`,{body:{channelId}}); if (!Array.isArray(result.files)) throw new Error('Invalid file listing.'); return result.files; },
    async download({channelId,id}) {
      const {bytes,headers} = await serviceRequest(url,`${endpoint}/channel-attachment?${new URLSearchParams({channelId,id})}`,{method:'GET',maxBytes:6291456});
      // Keep downloads authenticated and same-origin; never expose a remote URL or token.
      return {statusCode:200,headers:{'Content-Type':'application/octet-stream','Content-Disposition':headers.get('content-disposition') || 'attachment','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'},isBase64Encoded:true,body:bytes.toString('base64')};
    },
  };
}
