import http from 'node:http';
import https from 'node:https';
import { CLIENT_IP_HEADER, getTrustedClientIp, signClientIp } from './client_ip.js';

/** Picks the transport matching the target URL scheme. */
const lib = (u) => (u.protocol === 'http:' ? http : https);

const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate',
  'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'
]);

/** Resolves standby target URL from lease holder node ID. */
export function resolveProxyTarget(holder) {
  const m = typeof holder === 'string' && holder.match(/^vps-(s\d+)$/);
  return m ? `https://${m[1]}.khuyendaxoa.com` : null;
}

/** Filters out hop-by-hop headers from a header object. */
function filterHeaders(headers, isUpgrade = false) {
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const lk = k.toLowerCase();
    if (isUpgrade && (lk === 'connection' || lk === 'upgrade' || lk.startsWith('sec-websocket-'))) {
      out[k] = v;
    } else if (!HOP_BY_HOP.has(lk)) {
      out[k] = v;
    }
  }
  return out;
}

/** Prepares request headers with forwarded metadata and target host. */
function prepareReqHeaders(req, targetUrl, isUpgrade = false) {
  const headers = filterHeaders(req.headers, isUpgrade);
  headers.host = targetUrl.host;
  headers['x-inu-proxied-by'] = 'standby';
  // máy đang phục vụ chỉ tin địa chỉ người chơi khi có chữ ký của cụm, giá trị do người gọi tự gửi thì bỏ.
  const signedIp = signClientIp(getTrustedClientIp(req));
  if (signedIp) {
    headers[CLIENT_IP_HEADER] = signedIp;
  } else {
    delete headers[CLIENT_IP_HEADER];
  }
  if (!headers['x-forwarded-proto']) {
    headers['x-forwarded-proto'] = 'https';
  }
  const remote = req.socket?.remoteAddress;
  if (remote) {
    const existing = headers['x-forwarded-for'];
    headers['x-forwarded-for'] = existing ? `${existing}, ${remote}` : remote;
  }
  return headers;
}

/** Forwards an HTTP request to standby target. */
export function proxyHttp(req, res, targetBase, opts = {}) {
  const targetUrl = new URL(req.url, targetBase);
  const timeoutMs = opts.timeoutMs ?? 30000;
  const headers = prepareReqHeaders(req, targetUrl, false);

  let finished = false;
  const upstreamReq = lib(targetUrl).request(targetUrl, {
    method: req.method,
    headers,
    timeout: timeoutMs
  });

  const handleError = (err) => {
    if (finished) return;
    finished = true;
    if (err) console.warn('[StandbyProxy]', err.message || err);
    upstreamReq.destroy();
    if (!res.headersSent) {
      res.writeHead(502, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(JSON.stringify({
        ok: false,
        Status: -1,
        Code: 502,
        Message: 'Máy chủ chính đang bận, vui lòng thử lại!'
      }));
    } else {
      res.destroy();
    }
  };

  upstreamReq.on('timeout', () => handleError(new Error('Upstream timeout')));
  upstreamReq.on('error', handleError);

  res.on('close', () => {
    if (!finished && !res.writableFinished) {
      finished = true;
      upstreamReq.destroy();
    }
  });

  upstreamReq.on('response', (upstreamRes) => {
    if (finished) return;
    const resHeaders = filterHeaders(upstreamRes.headers, false);
    res.writeHead(upstreamRes.statusCode || 500, resHeaders);
    upstreamRes.pipe(res);
    upstreamRes.on('end', () => { finished = true; });
    upstreamRes.on('error', handleError);
  });

  req.pipe(upstreamReq);
}

/** Forwards a WebSocket upgrade request to standby target. */
export function proxyUpgrade(req, socket, head, targetBase, opts = {}) {
  const targetUrl = new URL(req.url, targetBase);
  const timeoutMs = opts.timeoutMs ?? 30000;
  const headers = prepareReqHeaders(req, targetUrl, true);

  const upstreamReq = lib(targetUrl).request(targetUrl, {
    method: req.method || 'GET',
    headers,
    timeout: timeoutMs
  });

  let done = false;
  let upgraded = false;
  const abort = (err) => {
    if (done) return;
    done = true;
    if (err) console.warn('[StandbyProxy]', err.message || err);
    upstreamReq.destroy();
    socket.destroy();
  };

  upstreamReq.on('timeout', () => { if (!upgraded) abort(new Error('Upgrade timeout')); });
  upstreamReq.on('error', abort);
  upstreamReq.on('response', () => abort(new Error('Upgrade refused by upstream')));
  socket.on('error', abort);

  upstreamReq.on('upgrade', (upstreamRes, upstreamSocket, upstreamHead) => {
    if (done) return;
    upgraded = true;
    upstreamSocket.setTimeout(0);
    socket.setTimeout(0);
    let headerStr = 'HTTP/1.1 101 Switching Protocols\r\n';
    const raw = upstreamRes.rawHeaders || [];
    for (let i = 0; i < raw.length; i += 2) {
      headerStr += `${raw[i]}: ${raw[i + 1]}\r\n`;
    }
    headerStr += '\r\n';

    socket.write(headerStr);
    if (upstreamHead && upstreamHead.length > 0) {
      socket.write(upstreamHead);
    }
    if (head && head.length > 0) {
      upstreamSocket.write(head);
    }

    const cleanup = (err) => {
      if (done) return;
      done = true;
      if (err) console.warn('[StandbyProxy]', err.message || err);
      upstreamSocket.destroy();
      socket.destroy();
    };

    upstreamSocket.on('error', cleanup);
    upstreamSocket.on('close', cleanup);
    socket.on('close', cleanup);

    upstreamSocket.pipe(socket);
    socket.pipe(upstreamSocket);
  });

  upstreamReq.end();
}
