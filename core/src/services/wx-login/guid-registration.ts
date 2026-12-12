import WebSocket from 'ws';

const SUBSCRIBE_URL = 'wss://yybadaccessuse.3g.qq.com/pcyyb/subscribe';

/** Register the desktop-client identity before issuing its OAuth QR code.
 * Backport of upstream d181526a; use the existing RFC6455 client dependency.
 */
export function registerClientGuid(
    guid: string,
    timeoutMs = 12_000,
    Socket: typeof WebSocket = WebSocket,
): Promise<void> {
    if (!/^[a-f0-9]{32}$/.test(guid)) return Promise.reject(new Error('Invalid WeChat client GUID'));
    return new Promise((resolve, reject) => {
        const payload = Buffer.from(JSON.stringify({ guid, type: 2 }));
        const socket = new Socket(SUBSCRIBE_URL, { handshakeTimeout: timeoutMs });
        let settled = false;
        const finish = (error?: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            socket.terminate();
            if (error) reject(error);
            else resolve();
        };
        const timer = setTimeout(() => finish(new Error('微信登录客户端注册超时，请重新获取二维码')), timeoutMs);
        socket.once('open', () => socket.ping(payload));
        // This gateway sends a fixed PONG instead of echoing the PING payload.
        // Observed on Linux02: 22 bytes, "this is a pong from me".
        socket.on('pong', (data: Buffer) => {
            if (Buffer.from(data).equals(payload) || data.toString() === 'this is a pong from me') finish();
        });
        socket.on('error', () => finish(new Error('微信登录客户端注册失败，请重新获取二维码')));
        socket.once('close', () => finish(new Error('微信登录客户端注册连接提前关闭，请重新获取二维码')));
        socket.once('unexpected-response', () => finish(new Error('微信登录客户端注册被拒绝，请重新获取二维码')));
    });
}
