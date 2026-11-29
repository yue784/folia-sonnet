import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NATIVE_PLUGIN_NAMES } from '../../../src/platform/nativePlugins';

// test/unit/contracts/nativePluginRegistry.test.ts
// 原生插件的注册点只有 src/platform/nativePlugins.ts 一处。
//
// 守住两件事：① 业务代码不许再自己 registerPlugin（同一插件名会在好几个文件里各写一份类型）；
// ② 用到的插件名必须在 NATIVE_PLUGIN_NAMES 里，写错名字在编译期就该报，不等到真机。
//
// 只扫源码文本，不看 AST：这条规则要拦的就是「新写的文件又自己注册一次」。

const SRC = join(process.cwd(), 'src');
const REGISTRY = join(SRC, 'platform', 'nativePlugins.ts');

const sourceFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
        return sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
});

const files = sourceFiles(SRC);
const text = (file: string) => readFileSync(file, 'utf8');

describe('原生插件注册点', () => {
    it('只有 platform/nativePlugins.ts 调用 registerPlugin', () => {
        const offenders = files
            .filter(file => file !== REGISTRY)
            .filter(file => /\bregisterPlugin\s*</.test(text(file)))
            .map(file => relative(process.cwd(), file));
        expect(offenders).toEqual([]);
    });

    it('用到的插件名都在清单里', () => {
        const used = new Set<string>();
        for (const file of files) {
            for (const match of text(file).matchAll(/nativePlugin\s*<[^>]*>\s*\(\s*'([^']+)'\s*\)/g)) {
                used.add(match[1]);
            }
        }
        const unknown = [...used].filter(name => !(NATIVE_PLUGIN_NAMES as readonly string[]).includes(name));
        expect(unknown).toEqual([]);
    });
});
