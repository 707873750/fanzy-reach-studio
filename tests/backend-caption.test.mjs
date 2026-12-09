import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import { createRequire } from 'node:module';
const nativeRequire = createRequire(import.meta.url);
const settings = { backendUrl: 'https://backend.example.test', deepSeekKeyEncrypted: 'legacy-provider-key' };
let saved = 0, calls = 0, handler;
const dependencies = {
  electron: { safeStorage: { isEncryptionAvailable: () => true, decryptString: value => value.toString(), encryptString: value => Buffer.from(value) } },
  './store': { getStore: () => ({ settings }), persistStore: async () => { saved++; } },
  './settings-service': {getSettings: () => ({backendLoggedIn:!!settings.backendTokenEncrypted,backendSessionExpired:!!settings.backendSessionExpired})}, './image-service': {}, '../shared/image-generation': {}
};
const sandbox = { exports: {}, require: name => dependencies[name] ?? nativeRequire(name), Buffer, URL, AbortSignal, process:{env:{}},
  fetch: async (url, options) => { calls++; return handler(url, options); } };
const source = (await fs.readFile('src/main/backend-service.ts', 'utf8')).replace('import.meta.env.MAIN_VITE_BACKEND_URL', 'undefined');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText, sandbox);
const api = sandbox.exports;
const input = { images: ['data:image/jpeg;base64,fixture'], platforms: ['x'], shared: false, hasVideo: false };
await assert.rejects(api.backendCaption(input), /请先登录/);
assert.equal(calls, 0); // A legacy local provider key must never bypass backend login.
settings.backendTokenEncrypted = Buffer.from('a'.repeat(64)).toString('base64');
handler = async (url, options) => {
  assert.equal(url, 'https://backend.example.test/api/captions');
  assert.equal(options.headers.Authorization, 'Bearer ' + 'a'.repeat(64));
  assert.equal(options.redirect, 'error');
  assert.deepEqual(JSON.parse(options.body), input);
  assert.ok(!options.body.includes('legacy-provider-key'));
  return new Response(JSON.stringify({ caption: 'Generated copy', hashtags: [] }));
};
assert.equal((await api.backendCaption(input)).caption, 'Generated copy');
handler = async () => { throw new Error('private network error'); };
await assert.rejects(api.backendCaption(input), error => error.message.includes('原草稿已保留') && !error.message.includes('private'));
handler = async () => new Response('not-json');
await assert.rejects(api.backendCaption(input), /格式不正确/);
handler = async () => new Response('x'.repeat(256 * 1024 + 1));
await assert.rejects(api.backendCaption(input), /大小限制/);
handler = async () => new Response(JSON.stringify({ error: '请先登录' }), { status: 401 });
await assert.rejects(api.backendCaption(input), /登录已过期/);
assert.equal(settings.backendTokenEncrypted, undefined);
assert.equal(saved, 1);
const before = calls;
await assert.rejects(api.backendCaption(input), /登录已过期/);
assert.equal(calls, before);
assert.equal(await api.backendAccount(), null);
assert.equal(calls, before);
assert.equal(settings.backendSessionExpired, true);

const sessionA = Buffer.from('a'.repeat(64)).toString('base64');
const sessionB = Buffer.from('b'.repeat(64)).toString('base64');
settings.backendTokenEncrypted = sessionA;
settings.backendPendingTask = {id:'keep-task'};
delete settings.backendSessionExpired;
let finish;
handler = () => new Promise(resolve => { finish = resolve; });
const first = api.backendAccount(), duplicate = api.backendAccount();
assert.equal(calls, before + 1);
finish(new Response('proxy authentication error', {status:401}));
assert.equal(await first, null);
assert.equal(await duplicate, null);
assert.equal(settings.backendTokenEncrypted, undefined);
assert.equal(settings.backendPendingTask.id, 'keep-task');
assert.equal(await api.backendAccount(), null);
assert.equal(calls, before + 1);

// A delayed 401 for the old session must never log out a new session.
settings.backendTokenEncrypted = sessionA;
delete settings.backendSessionExpired;
const stale = api.backendAccount();
settings.backendTokenEncrypted = sessionB;
finish(new Response(null, {status:401}));
assert.equal(await stale, null);
assert.equal(settings.backendTokenEncrypted, sessionB);
assert.equal(settings.backendSessionExpired, undefined);
handler = async () => { throw new Error('network offline'); };
await assert.rejects(api.backendAccount(), /无法连接 AI 后端/);
assert.equal(settings.backendTokenEncrypted, sessionB);

settings.backendSessionExpired = true;
handler = async () => new Response(JSON.stringify({token:'b'.repeat(64),account:{user:{id:'demo'}}}));
const loggedIn = await api.backendLogin('demo','fixture-password');
assert.equal(loggedIn.backendLoggedIn,true);
assert.equal(loggedIn.backendSessionExpired,false);
handler = async () => new Response(JSON.stringify({error:'账号或密码错误。'}),{status:401});
await assert.rejects(api.backendLogin('demo','incorrect'),/账号或密码错误/);
assert.equal(settings.backendTokenEncrypted,sessionB);
assert.equal(settings.backendSessionExpired,undefined);
console.log('PASS: backend-only caption routing, session headers, no legacy-key fallback, safe failures, response limits and expired-session cleanup');
console.log('PASS: account request deduplication, quiet logged-out state, HTML/empty 401, stale-session isolation, network errors and reauthentication');
