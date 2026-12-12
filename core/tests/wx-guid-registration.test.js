const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/services/wx-login/guid-registration.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(source, { module: moduleUnderTest, exports: moduleUnderTest.exports, Buffer, setTimeout, clearTimeout, require });
const { registerClientGuid } = moduleUnderTest.exports;
const guid = '0123456789abcdef0123456789abcdef';

test('registration sends real PING shape to subscribe host and accepts matching PONG only', async () => {
    let socket;
    class Socket extends EventEmitter {
        constructor(url, options) { super(); socket = this; assert.equal(url, 'wss://yybadaccessuse.3g.qq.com/pcyyb/subscribe'); assert.equal(options.handshakeTimeout, 500); queueMicrotask(() => this.emit('open')); }
        ping(data) { assert.deepEqual(JSON.parse(data.toString()), { guid, type: 2 }); this.emit('pong', Buffer.from('other')); queueMicrotask(() => this.emit('pong', data)); }
        terminate() { this.terminated = true; }
    }
    await registerClientGuid(guid, 500, Socket);
    assert.equal(socket.terminated, true);
});

for (const event of ['error', 'close', 'unexpected-response', 'timeout']) {
    test(`registration ${event} fails closed and terminates its socket`, async () => {
        let socket;
        class Socket extends EventEmitter {
            constructor() { super(); socket = this; if (event !== 'timeout') queueMicrotask(() => this.emit(event)); }
            terminate() { this.terminated = true; }
        }
        await assert.rejects(registerClientGuid(guid, 20, Socket), /微信登录客户端注册/);
        assert.equal(socket.terminated, true);
    });
}

test('invalid GUID cannot open a socket', async () => {
    class Socket { constructor() { assert.fail('must not connect'); } }
    await assert.rejects(registerClientGuid('web', 20, Socket), /Invalid WeChat client GUID/);
});

test('actual gateway fixed PONG registers the client without requiring an RFC echo', async () => {
    class Socket extends EventEmitter {
        constructor() { super(); queueMicrotask(() => this.emit('open')); }
        ping() { this.emit('pong', Buffer.from('this is a pong from me')); }
        terminate() {}
    }
    await registerClientGuid(guid, 500, Socket);
});
