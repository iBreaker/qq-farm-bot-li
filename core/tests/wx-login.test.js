const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadService(registerClientGuid = async () => {}) {
    const filename = path.join(__dirname, '../src/services/wx-login/service.ts');
    const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    }).outputText;
    const module = { exports: {} };
    const context = { module, exports: module.exports, Buffer, URL, URLSearchParams, Headers, AbortController, setTimeout, clearTimeout,
        fetch: (...args) => global.fetch(...args),
        require: name => name === './guid-registration' ? { registerClientGuid }
            : name === './native-protocol' ? { getNativeWxLoginCode: () => { throw new Error('Unexpected game login'); } }
                : require(name) };
    vm.runInNewContext(source, context, { filename });
    return module.exports;
}

const { WxLoginService } = loadService();

test('WeChat confirm fetches user info and uses nick_name for the session nickname', async () => {
    const originalFetch = global.fetch;
    const calls = [];
    const responses = [
        '{}',
        JSON.stringify({ code: 0, ext_info: { list_s: { login_buffer: { value: ['login-buffer'] } } } }),
        JSON.stringify({ code: 0, nick_name: 'wechat-nickname', head_img_url: 'https://example.test/avatar.jpg' }),
    ];

    global.fetch = async (url, init = {}) => {
        calls.push({ url: String(url), init });
        const body = responses.shift();
        assert.notEqual(body, undefined);
        return {
            status: 200,
            headers: new Headers(),
            arrayBuffer: async () => Buffer.from(body),
        };
    };

    try {
        const session = {
            cookies: new Map([
                ['openid', 'openid-value'],
                ['accesstoken', 'access-token-value'],
                ['refreshtoken', 'refresh-token-value'],
            ]),
            uuid: 'uuid',
            guid: '0123456789abcdef0123456789abcdef',
            oauthCode: 'oauth-code',
        };

        await new WxLoginService().confirm(session);

        assert.deepEqual(calls.map(call => new URL(call.url).pathname), [
            '/pc_yyb/pcyyb_oauth',
            '/pc_yyb_auth/pcyyb_get_wx_login_buffer_auth',
            '/pc_yyb/pcyyb_get_user_info',
        ]);
        assert.equal(session.nickname, 'wechat-nickname');
        const callback = calls[0];
        assert.equal(new URL(callback.url).searchParams.get('state'), session.guid);
        assert.equal(callback.init.headers.get('User-Agent'), 'YYBAppClient/5.10.8200.6949');
        assert.equal(callback.init.headers.get('Referer'), 'https://open.weixin.qq.com/');
        assert.equal(callback.init.headers.get('Ual-Access-Guid'), session.guid);
        assert.ok(callback.init.headers.get('Cookie').includes(`guid=${session.guid}`));
        const infoHeaders = calls[2].init.headers;
        const timestamp = infoHeaders.get('Ual-Access-Timestamp');
        const nonce = infoHeaders.get('Ual-Access-Nonce');
        assert.equal(infoHeaders.get('Ual-Access-Access-Token'), 'access-token-value');
        assert.equal(infoHeaders.get('Ual-Access-Openid'), 'openid-value');
        assert.equal(
            infoHeaders.get('Ual-Access-Signature'),
            crypto.createHash('md5').update(`${timestamp}${nonce}`).digest('hex'),
        );
    }
    finally {
        global.fetch = originalFetch;
    }
});

test('QR uses the registered GUID as state before any HTTP request', async () => {
    const originalFetch = global.fetch;
    const events = [];
    let registered;
    const { WxLoginService } = loadService(async guid => { registered = guid; events.push('registered'); });
    global.fetch = async url => {
        events.push('http');
        const u = new URL(url);
        if (events.length === 2) {
            assert.match(registered, /^[a-f0-9]{32}$/);
            assert.equal(u.searchParams.get('state'), registered);
        }
        return { status: 200, headers: new Headers(), arrayBuffer: async () => Buffer.from(events.length === 2 ? '<img src="/connect/qrcode/test-uuid">' : 'qr') };
    };
    try {
        const { session, qr } = await new WxLoginService().createQrSession();
        assert.equal(session.guid, registered);
        assert.equal(session.uuid, 'test-uuid');
        assert.equal(qr.toString(), 'qr');
        assert.deepEqual(events, ['registered', 'http', 'http']);
    } finally { global.fetch = originalFetch; }
});

test('registration failure cannot issue an unregistered QR; old session cannot exchange OAuth code', async () => {
    const originalFetch = global.fetch;
    let calls = 0;
    global.fetch = async () => { calls++; throw new Error('Unexpected HTTP'); };
    try {
        const { WxLoginService } = loadService(async () => { throw new Error('registration failed'); });
        await assert.rejects(new WxLoginService().createQrSession(), /registration failed/);
        await assert.rejects(new WxLoginService().confirm({ cookies: new Map(), uuid: 'old', oauthCode: 'code' }), /重新获取/);
        assert.equal(calls, 0);
    } finally { global.fetch = originalFetch; }
});
