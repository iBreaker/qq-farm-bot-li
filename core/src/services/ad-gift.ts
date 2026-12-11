export {};

// Native validation entry only. Do not schedule until real delivery is verified.
const fs = require('node:fs');
const { getDataFile, ensureDataDir } = require('../config/runtime-paths');
const { getSystemDateKey } = require('../utils/utils');
const commerce = require('./commerce');
const mall = require('./mall');
const warehouse = require('./warehouse');

function fail(code: string): never { throw Object.assign(new Error(code), { code }); }

async function validateAdGift(): Promise<any> {
    if (process.env.QQ_FARM_AD_GIFT_VALIDATION !== '1') fail('AD_GIFT_VALIDATION_DISABLED');
    if (process.env.FARM_ACCOUNT_ID !== '2') fail('AD_GIFT_ACCOUNT_DENIED');
    ensureDataDir();
    const day = String(getSystemDateKey());
    if (!/^\d{4}-?\d{2}-?\d{2}$/.test(day)) fail('AD_GIFT_DATE_INVALID');
    const file = getDataFile(`ad-gift-validation-2-${day}.json`);
    if (fs.existsSync(file)) fail('AD_GIFT_ALREADY_ATTEMPTED');
    const signature = (items: any[]) => items.map(item => `${Number(item.id)}:${Number(item.count)}`).sort().join('|');
    const goods = (await commerce.getMallCatalog(1)).goods.find((item: any) => item.id === 1059);
    if (!goods || goods.isFree !== true || goods.price?.id !== 0 || goods.price?.count !== 0
        || goods.purchaseStatus !== 'ad_required' || goods.limit?.remaining !== 1
        || signature(goods.rewards || []) !== '6011:2|80001:5') fail('AD_GIFT_OFFER_CHANGED');
    const readBag = async () => {
        const totals: Record<string, number> = { '80001': 0, '6011': 0 };
        for (const item of warehouse.getBagItems(await warehouse.getBag({ fresh: true }))) {
            const id = String(item.id);
            if (Object.hasOwn(totals, id)) totals[id] += Number(item.count);
        }
        if (Object.values(totals).some(value => !Number.isSafeInteger(value) || value < 0)) fail('AD_GIFT_BAG_INVALID');
        return totals;
    };
    const before = await readBag();
    let fd: number;
    try { fd = fs.openSync(file, 'wx', 0o600); }
    catch (error: any) { if (error.code === 'EEXIST') fail('AD_GIFT_ALREADY_ATTEMPTED'); throw error; }
    const result: any = { accountId: '2', goodsId: 1059, state: 'pending', before, remainingBefore: 1, confirmed: false };
    try { fs.writeFileSync(fd, JSON.stringify(result)); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    let reply: any;
    try { reply = await mall.purchaseMallGoods(1059, 1); }
    catch (error: any) {
        const code = String(error.code || String(error.message || '').match(/code=(\d+)/)?.[1] || 'UNCONFIRMED');
        result.errorCode = /^[A-Z_0-9]{1,80}$/.test(code) ? code : 'UNCONFIRMED';
    }
    try {
        result.after = await readBag();
        result.remainingAfter = (await commerce.getMallCatalog(1)).goods.find((item: any) => item.id === 1059)?.limit?.remaining;
        result.confirmed = reply?.success === true && Number(reply.goods_id) === 1059
            && signature(reply.reward_items || []) === '6011:2|80001:5' && result.remainingAfter === 0
            && result.after['80001'] - before['80001'] === 5 && result.after['6011'] - before['6011'] === 2;
    } catch { result.errorCode = result.errorCode || 'READBACK_UNCONFIRMED'; }
    result.state = result.confirmed ? 'inventory_confirmed' : 'not_confirmed';
    const temp = file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(result) + '\n', { mode: 0o600 });
    fs.renameSync(temp, file);
    return result;
}

module.exports = { validateAdGift };
