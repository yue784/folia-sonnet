// src/library/core/suite/suiteCardRail.model.ts
//
// 当前 suite 的卡流组件，只留一个查表口子。
//
// 为什么不直接从 `registry.ts` 拿：registry 用 eager 模式的 import.meta.glob 把所有 suite 的 entry
// 一次装进来，而 suite 里的界面（榜单、专辑墙这些子页）又要问「本套 suite 的卡流是哪个组件」。
// 直接 import registry 就成环：registry → suites/grid/entry → Grid3D → 榜单子页 → registry。
// 环在 ESM 里能不能跑是一回事，能不能保证初始化顺序是另一回事 —— 这里不留这个赌注。
//
// 所以这个文件谁都不 import：只存一个查表函数，装填由 registry 在自己装配时完成（见 registry 末尾）。
// 读的时机在渲染，那时 registry 早就装填完了；真没装填（单独引一个组件做测试）也只是没有卡流，
// 和「这套 suite 没声明 cardRail」是同一种结果。

import type React from 'react';
import type { LibraryCardRailProps } from './suite.contract';

type CardRailLookup = () => React.ComponentType<LibraryCardRailProps> | undefined;

let lookup: CardRailLookup | undefined;

/** 由 registry 在装配 suite 索引之后调用，且只该调用一次。 */
export const registerSuiteCardRail = (fn: CardRailLookup): void => {
    lookup = fn;
};

/** 当前 suite 声明的卡流组件；这套 suite 没声明就是 undefined。 */
export const resolveCardRail = (): React.ComponentType<LibraryCardRailProps> | undefined => lookup?.();
