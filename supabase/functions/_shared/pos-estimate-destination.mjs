const encoder = new TextEncoder();

export async function destinationKey(project, serviceKey) {
 const response = await fetch(project + '/rest/v1/rpc/pos_estimate_destination_key', {
  method: 'POST',
  headers: {apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json'},
  body: '{}',
  redirect: 'error',
  signal: AbortSignal.timeout(5000),
 });
 if (!response.ok) throw new Error('Estimate destination is unconfigured');
 const secret = await response.json();
 if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) throw new Error('Estimate destination is unconfigured');
 return crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);
}

export async function destinationHeaders(key, body, timestamp = String(Date.now())) {
 const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(timestamp + '.' + body));
 return {
  'Content-Type': 'application/json',
  'X-Persen-Timestamp': timestamp,
  'X-Persen-Signature': Array.from(new Uint8Array(signature), value => value.toString(16).padStart(2, '0')).join(''),
 };
}

export async function verifyDestinationRequest(key, body, headers, now = Date.now()) {
 const timestamp = headers.get('X-Persen-Timestamp') || '';
 const signature = headers.get('X-Persen-Signature') || '';
 if (!/^\d{13}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > 60000 || !/^[a-f0-9]{64}$/.test(signature)) return false;
 const bytes = Uint8Array.from(signature.match(/../g), pair => parseInt(pair, 16));
 return crypto.subtle.verify('HMAC', key, bytes, encoder.encode(timestamp + '.' + body));
}
