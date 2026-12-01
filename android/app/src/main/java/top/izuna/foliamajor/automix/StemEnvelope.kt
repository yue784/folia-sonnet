package top.izuna.foliamajor.automix

// android/app/src/main/java/top/izuna/foliamajor/automix/StemEnvelope.kt
// 一次分离的「副产品」：从四轨波形上算出来的那几十条曲线。
//
// 以前这段只活在 FoliaAutomixModelsPlugin 的 private 方法里，于是它天然属于「鼓轨分析」这条路。
// 但同一首歌做人声/伴奏分离时，四轨波形在手里过了一遍、最后只取走 vocals 写 AAC ——
// 鼓点频带与包络全被丢掉，动感那条路只好再跑一次 SCNet 把同样的东西算回来。
//
// 所以把「算」抽成这里的一份：**谁分离，谁顺手算**；算出来的东西落盘（见 StemSidecar），
// 另一个消费者直接读。计算和编码也分开 —— 原来算完立刻 base64 过桥，
// 现在可以先拿到 FloatArray，由调用方决定是过桥还是存盘。

/**
 * 一整套曲线。
 *
 * `curves` 的键就是 JS 侧认的名字（bass / vocals / kick / vocalBody …），
 * 值与值之间必须**等长**：Web 侧按帧位置摆曲线，短一帧整块后面的时间轴都会错位。
 */
internal class StemCurves(
    val fps: Int,
    val frames: Int,
    val curves: Map<String, FloatArray>,
)

internal object StemEnvelope {

    /** 曲线的帧率。50ms 一帧：够画，也不至于把一条四分钟的歌撑到几 MB。 */
    const val FPS = 25

    private fun hop(sampleRate: Int): Int = (sampleRate / FPS).coerceAtLeast(1)

    /**
     * 从一块四轨波形上算出全部曲线。
     *
     * @param stems null = 这一段是数字静音、没跑推理。这时照样交等长的零曲线：
     *              不交会让时间轴在这里断掉，交空数组则长度对不上、后面的块全部错位。
     * @param left  原始混音左声道（亮度与整体能量用）
     * @param right 原始混音右声道
     */
    fun compute(
        stems: Map<String, Array<FloatArray>>?,
        left: FloatArray,
        right: FloatArray,
        sampleRate: Int = ScnetRunner.SAMPLE_RATE,
        tag: String = "",
    ): StemCurves {
        val h = hop(sampleRate)
        val mix = arrayOf(left, right)
        val frames = (left.size + h - 1) / h

        fun pad(a: FloatArray): FloatArray =
            if (a.size == frames) a else FloatArray(frames) { a.getOrElse(it) { 0f } }

        fun curve(stem: Array<FloatArray>?, lowHz: Double, highHz: Double): FloatArray =
            if (stems == null) FloatArray(frames)
            else pad(VocalCurve.bandRms(stem, h, lowHz, highHz, sampleRate))

        /*
         * 亮度只从**其余乐器**取，不再从整混音取。
         *
         * 整混音 4kHz 以上几乎被镲片与军鼓的高频占满：鼓点每敲一下，这条曲线就跳一下。
         * 读它的画面（雾的浓淡、光束宽度、辉光强度）于是跟着鼓闪 —— 这正是「不是鼓的
         * 画面却被鼓带着抖」。other 轨里是吉他 / 键盘 / 弦乐这些真正决定明暗的东西。
         */
        val brightnessSource = stems?.get("other")?.takeIf { it.isNotEmpty() && it[0].isNotEmpty() } ?: mix

        /*
         * 人声净曲线：不是「vocals 在 250–2000 的 RMS」，而是把鼓在这个频段里的残留
         * 一并扣掉之后的结果。军鼓主体就在 150–2500，和男声基频、女声低次谐波完全重叠，
         * 光靠分轨减不干净 —— 分得再准，重叠的那部分还在。
         * 具体三步（谱减 / 上升沿门控 / 中值+跟随）见 [VocalCurve]。
         */
        val vocalBody = if (stems == null) FloatArray(frames) else pad(VocalCurve.envelope(stems["vocals"], stems["drums"], h))

        /*
         * 语义层：发声 / 基频 / 和弦 / 调性。
         *
         * 三条都从**已分离的波形**上算，不额外跑模型：人声轨给发声与基频，
         * 人声 + 其余乐器给色度谱（和弦）。鼓已经在这两条轨之外，色度谱不会被鼓的
         * 宽频瞬态糊成一团 —— 这正是「和弦跟着鼓点乱跳」的根因。
         */
        val features = if (stems == null) {
            AudioFeatures.empty(frames)
        } else {
            AudioFeatures.analyze(stems["vocals"], stems["other"], h, frames)
        }

        if (stems != null && vocalBody.isNotEmpty() && tag.isNotEmpty()) {
            /* 一行日志给真机排查：净曲线的均值与峰值。与调用方的「鼓 x‰ 人声 y‰」凑起来能分清
             * 「本来就没唱」「谱减削过头」「Web 侧没接上」三种情况。 */
            var sum = 0f
            var peak = 0f
            for (value in vocalBody) {
                sum += value
                if (value > peak) peak = value
            }
            android.util.Log.i(
                "Automix",
                "vocal net[$tag]: 均值 ${Math.round(sum / vocalBody.size * 1000)}‰" +
                    " 峰值 ${Math.round(peak * 1000)}‰（已减鼓）",
            )
        }

        /*
         * 顺序即协议：前四条是老字段，含义不变，旧数据也能对上；后面是逐层细化出来的。
         * 新加的曲线一律追加在末尾，别插到中间 —— 落盘的 sidecar 按名字读，但日志与
         * 调试工具会按顺序看。
         */
        val all = linkedMapOf(
            "bass" to curve(stems?.get("bass"), 0.0, 0.0),
            "vocals" to curve(stems?.get("vocals"), 0.0, 0.0),
            "other" to curve(stems?.get("other"), 0.0, 0.0),
            "energy" to (if (stems == null) FloatArray(frames) else pad(VocalCurve.bandRms(mix, h, 0.0, 0.0, sampleRate))),
            "bassSub" to curve(stems?.get("bass"), 0.0, 80.0),
            "vocalAir" to curve(stems?.get("vocals"), 3000.0, 0.0),
            "brightness" to (if (stems == null) FloatArray(frames) else pad(VocalCurve.bandRms(brightnessSource, h, 4000.0, 0.0, sampleRate))),
            "kick" to curve(stems?.get("drums"), 0.0, 150.0),
            "snare" to curve(stems?.get("drums"), 150.0, 6000.0),
            "hat" to curve(stems?.get("drums"), 6000.0, 0.0),
            "drums" to curve(stems?.get("drums"), 0.0, 0.0),
            "vocalBody" to vocalBody,
            "harmony" to curve(stems?.get("other"), 250.0, 2000.0),
            "pad" to curve(stems?.get("other"), 80.0, 250.0),
            "vocalVoicing" to features.voicing,
            "vocalPitch" to features.pitch,
            "chordRoot" to features.chordRoot,
            "chordMinor" to features.chordMinor,
            "chromaMean" to features.chromaMean,
        )
        return StemCurves(FPS, frames, all)
    }

    /** 把多段曲线首尾接起来。块与块之间按各自的 `frames` 拼，短的补零。 */
    fun concat(chunks: List<StemCurves>): Map<String, FloatArray> {
        val names = chunks.firstOrNull()?.curves?.keys ?: return emptyMap()
        val total = chunks.sumOf { it.frames }
        return names.associateWith { name ->
            val out = FloatArray(total)
            var at = 0
            for (chunk in chunks) {
                val data = chunk.curves[name]
                if (data != null) System.arraycopy(data, 0, out, at, minOf(data.size, chunk.frames))
                at += chunk.frames
            }
            out
        }
    }
}
