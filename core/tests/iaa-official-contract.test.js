const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const protobuf = require('protobufjs');
const fixture = require('./fixtures/iaa-official-wire.json');
const root = new protobuf.Root().loadSync(path.join(__dirname, '../src/proto/iaapb.proto'), { keepCase: true });

for (const [index, item] of fixture.cases.entries()) {
    test(`official IAA encoder bytes ${index + 1}: ${item.type}`, () => {
        const type = root.lookupType(`gamepb.iaapb.${item.type}`);
        const encoded = Buffer.from(type.encode(type.fromObject(item.input)).finish());
        assert.equal(encoded.toString('hex'), item.hex);
        const actual = type.toObject(type.decode(Buffer.from(item.hex, 'hex')), { longs: Number, enums: Number });
        assert.deepEqual(actual, item.input);
    });
}

test('pending/expired/limited states stay distinct from rewarded', () => {
    const type = root.lookupType('gamepb.iaapb.ReportAdReply');
    for (const status of [0, 1, 2, 3, 4]) {
        const decoded = type.decode(Buffer.from([8, status]));
        assert.equal(decoded.status, status);
        assert.equal(decoded.status === 2, status === 2);
        assert.equal(Object.hasOwn(decoded, 'success'), false);
    }
    const legacy = protobuf.parse('syntax="proto3"; message Reply { bool success=1; }').root.lookupType('Reply');
    assert.equal(legacy.decode(Buffer.from('0801', 'hex')).success, true, 'negative control: old bool decoder falsely labels PENDING true');
    assert.equal(type.decode(Buffer.from('0801', 'hex')).status === 2, false);
});

test('watch_failed is false after completion and true after failure', () => {
    const type = root.lookupType('gamepb.iaapb.ReportAdRequest');
    const finished = type.decode(Buffer.from('0a01661000', 'hex'));
    const failed = type.decode(Buffer.from('0a01661001', 'hex'));
    assert.equal(finished.ad_token, 'f');
    assert.equal(finished.watch_failed, false);
    assert.equal(failed.watch_failed, true);
    assert.equal(Object.hasOwn(finished, 'result'), false);
});
