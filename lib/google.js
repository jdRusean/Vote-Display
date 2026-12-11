'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { dataDir } = require('./store');

const credentialFile = path.join(__dirname, '..', 'config', 'google-oauth.json');
const tokenFile = path.join(dataDir, 'google-token.dpapi');
const scope = 'https://www.googleapis.com/auth/spreadsheets.readonly';
let pending = null;
let token = null;
let rejected = false; // Google refused the saved login during this run
const TIMEOUT_MS = 15000;

function friendly(message, status, code) {
  const error = new Error(message); error.status = status; error.code = code; return error;
}

// Network failures and timeouts become plain-language errors. A request that
// never answers is abandoned after 15 s so polling can retry instead of stalling.
async function request(url, options = {}) {
  try { return await fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') throw friendly('Google Sheets took too long to answer. Retrying automatically.', 504, 'timeout');
    throw friendly('Can’t reach Google. Check this computer’s internet connection; results will update again once it is back.', 503, 'offline');
  }
}

function credentials() {
  if (!fs.existsSync(credentialFile)) return null;
  const value = JSON.parse(fs.readFileSync(credentialFile, 'utf8'));
  const client = value.installed || value;
  if (!client.client_id || client.client_id.startsWith('YOUR_')) return null;
  return client;
}

function dpapi(mode, input) {
  if (process.platform !== 'win32') return input;
  const script = mode === 'protect'
    ? '$s=[Console]::In.ReadToEnd(); $v=ConvertTo-SecureString -String $s -AsPlainText -Force; ConvertFrom-SecureString -SecureString $v'
    : '$s=[Console]::In.ReadToEnd(); $v=ConvertTo-SecureString -String $s; [System.Net.NetworkCredential]::new("",$v).Password';
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    input, encoding: 'utf8', timeout: 10000, windowsHide: true,
    // Use Windows' built-in module. Bundled PowerShell modules on PATH can fail
    // Windows' authorization check when this app launches PowerShell from Node.
    env: { ...process.env, PSModulePath: path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules') }
  });
  if (result.status !== 0) throw new Error('Could not protect saved Google login for this Windows account');
  return result.stdout.trim();
}

function loadToken() {
  if (token) return token;
  if (!fs.existsSync(tokenFile)) return null;
  try { token = JSON.parse(dpapi('unprotect', fs.readFileSync(tokenFile, 'utf8'))); }
  catch { token = null; }
  return token;
}

function saveToken(value) {
  token = value;
  fs.writeFileSync(tokenFile, dpapi('protect', JSON.stringify(value)), { mode: 0o600 });
}

function status() {
  return { configured: Boolean(credentials()), signedIn: Boolean(loadToken()?.refresh_token) && !rejected };
}

function authUrl(port) {
  const client = credentials();
  if (!client) throw new Error('Google OAuth desktop credentials have not been installed');
  const state = crypto.randomBytes(24).toString('base64url');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const redirectUri = `http://127.0.0.1:${port}/oauth/callback`;
  pending = { state, verifier, redirectUri, expires: Date.now() + 10 * 60_000 };
  const params = new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirectUri, response_type: 'code',
    scope, access_type: 'offline', prompt: 'consent', state,
    code_challenge: challenge, code_challenge_method: 'S256'
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

async function exchange(code, state) {
  if (!pending || pending.state !== state || pending.expires < Date.now()) throw new Error('Google sign-in expired; start again');
  const { verifier, redirectUri } = pending;
  pending = null;
  const client = credentials();
  const body = new URLSearchParams({ code, client_id: client.client_id,
    redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier });
  if (client.client_secret) body.set('client_secret', client.client_secret);
  const response = await request('https://oauth2.googleapis.com/token', { method: 'POST', body });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error_description || result.error || 'Google sign-in failed');
  rejected = false;
  const previous = loadToken();
  if (!result.refresh_token && !previous?.refresh_token) throw new Error('Google did not provide a reusable login; please try again');
  saveToken({ access_token: result.access_token, refresh_token: result.refresh_token || previous.refresh_token,
    expires_at: Date.now() + result.expires_in * 1000 });
}

async function accessToken() {
  const saved = loadToken();
  if (!saved?.refresh_token) throw friendly('Sign in with Google first', 401, 'signed-out');
  if (rejected) throw friendly('Google sign-in expired or was removed. Choose Reconnect Google in Studio.', 401, 'reconnect');
  if (saved.access_token && saved.expires_at > Date.now() + 60_000) return saved.access_token;
  const client = credentials();
  if (!client) throw new Error('Google OAuth configuration is missing');
  const body = new URLSearchParams({ client_id: client.client_id,
    refresh_token: saved.refresh_token, grant_type: 'refresh_token' });
  if (client.client_secret) body.set('client_secret', client.client_secret);
  const response = await request('https://oauth2.googleapis.com/token', { method: 'POST', body });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (result.error === 'invalid_grant' || response.status === 401) {
      rejected = true;
      throw friendly('Google sign-in expired or was removed. Choose Reconnect Google in Studio.', 401, 'reconnect');
    }
    throw friendly('Google sign-in is temporarily unavailable. Retrying automatically.', 503, 'google-unavailable');
  }
  saveToken({ ...saved, access_token: result.access_token, expires_at: Date.now() + result.expires_in * 1000 });
  return result.access_token;
}

// Status codes are chosen for the overlay: it stops polling only on 404, which
// means "overlay deleted", so Google's own "not found" is reported as 502.
function sheetsError(status, body) {
  if (status === 401) {
    if (token) token.access_token = null; // refresh on the next request
    return friendly('Google sign-in needs to be renewed. Retrying; if this continues, choose Reconnect Google in Studio.', 401, 'unauthorized');
  }
  if (status === 403) return friendly('This Google account can’t open that Sheet. Check the Sheet’s sharing settings, or reconnect with an account that can view it.', 403, 'forbidden');
  if (status === 404) return friendly('This Google Sheet was not found. It may have been deleted, or the link is wrong.', 502, 'not-found');
  if (status === 429) return friendly('Google is limiting how often Sheets can be read right now. Results will continue automatically in about a minute.', 429, 'rate-limited');
  if (status >= 500) return friendly('Google Sheets is having a temporary problem. Retrying automatically.', 503, 'google-unavailable');
  return friendly(body?.error?.message || `Google Sheets error ${status}`, 502, 'bad-request');
}

async function api(endpoint) {
  const response = await request(`https://sheets.googleapis.com/v4/spreadsheets/${endpoint}`, {
    headers: { Authorization: `Bearer ${await accessToken()}` }
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw sheetsError(response.status, body);
  return body;
}

function sheetIdFromUrl(input) {
  const url = new URL(input);
  if (url.hostname !== 'docs.google.com') throw new Error('Paste a Google Sheets URL');
  const match = url.pathname.match(/^\/spreadsheets\/d\/([\w-]+)/);
  if (!match) throw new Error('Paste a Google Sheets URL');
  return match[1];
}

function quoteTab(name) { return `'${name.replaceAll("'", "''")}'`; }

async function describeSpreadsheet(id) {
  return api(`${encodeURIComponent(id)}?fields=properties(title),sheets(properties(title))`);
}

async function rowsForTab(id, tab) {
  const range = encodeURIComponent(`${quoteTab(tab)}!A:ZZ`);
  try {
    const result = await api(`${encodeURIComponent(id)}/values/${range}`);
    return result.values || [];
  } catch (error) {
    if (error.code === 'bad-request') throw friendly(`The response tab “${tab}” wasn’t found in this Sheet. If it was renamed, open the overlay in Studio and choose the tab again.`, 502, 'tab-missing');
    throw error;
  }
}

function signOut() { token = null; rejected = false; if (fs.existsSync(tokenFile)) fs.unlinkSync(tokenFile); }

module.exports = { status, authUrl, exchange, sheetIdFromUrl, describeSpreadsheet, rowsForTab, signOut };
