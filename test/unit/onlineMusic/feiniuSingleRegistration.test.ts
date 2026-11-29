import { describe, expect, it } from 'vitest';
import { listOnlineMusicProviders } from '@/services/onlineMusic/providerRegistry';

// test/unit/onlineMusic/feiniuSingleRegistration.test.ts
//
// Locks the fork/upstream platform-merge invariant: 上游 v0.7.26 带来了另一份 `fnmusic`
// (Electron safeStorage + folia-fnmusic:// 协议), 本 fork 的 `feiniu` 走原生 HTTP。两份都注册
// 会让平台列出现两个「飞牛」, 用户分不清点哪个。所以只注册 feiniu, fnmusic 保留文件但不注册。
//
// 这里直接对真实 registry 断言, 不 mock provider 列表 —— 防止未来跟上游时把 fnmusic 的注册
// 行又 merge 回来而没人发现。

describe('飞牛平台只注册一份', () => {
    it('feiniu 恰好注册一次, fnmusic 不注册', () => {
        const ids = listOnlineMusicProviders().map(provider => provider.id);
        expect(ids.filter(id => id === 'feiniu')).toHaveLength(1);
        expect(ids.filter(id => id === 'fnmusic')).toHaveLength(0);
    });
});
