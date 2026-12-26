package expo.modules.appblock

import expo.modules.appblock.SnatchDetector.Verdict
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Synthetic signals: they check the rules, not the calibration (that is the field test). */
class SnatchDetectorTest {
  private class Rec(val step: Long = 62L) {
    val d = SnatchDetector()
    var t = 10_000L
    val verdicts = ArrayList<Verdict>()
    fun feed(g: Float) { d.onSample(t, g)?.let { verdicts.add(it.verdict) }; t += step }
    fun hold(ms: Long, g: Float = 1f) { val end = t + ms; while (t < end) feed(g + if ((t / step) % 2 == 0L) 0.01f else 0f) }
    /** Oscillation around 1G: [amp] is half of the peak-to-peak swing. */
    fun move(ms: Long, amp: Float, hz: Double = 2.7) {
      val end = t + ms
      while (t < end) feed(abs(1f + amp * sin(2 * PI * hz * t / 1000.0).toFloat()))
    }
    fun peaks(vararg g: Float) = g.forEach { feed(it) }
  }

  @Test fun `largar no sofa nao dispara`() {
    val r = Rec(); r.hold(5000); r.hold(280, 0.1f); r.peaks(4.5f, 3.1f, 2.9f, 1.8f, 0.6f, 1.3f); r.hold(5000)
    assertEquals(listOf(Verdict.SUSPECT, Verdict.DISCARDED), r.verdicts)
  }

  @Test fun `bater na mesa sem queda livre e parar nao dispara`() {
    val r = Rec(); r.move(5000, 0.15f); r.peaks(3.4f, 3.0f, 2.9f, 1.4f); r.hold(5000)
    assertEquals(listOf(Verdict.SUSPECT, Verdict.DISCARDED), r.verdicts)
  }

  @Test fun `cair e ser apanhado do chao nao dispara`() {
    val r = Rec(); r.hold(5000); r.hold(400, 0.1f); r.peaks(6f, 3.5f, 2.9f); r.hold(900); r.move(1200, 0.3f); r.move(4000, 0.2f)
    assertTrue(Verdict.SNATCH !in r.verdicts)
  }

  @Test fun `guardar no bolso com forca e sair andando nao dispara`() {
    val r = Rec(); r.hold(5000); r.peaks(3f, 2.9f, 2.9f); r.move(6000, 0.17f, 1.8)
    assertTrue(Verdict.SNATCH !in r.verdicts)
  }

  @Test fun `arrancar da mao e correr dispara uma vez, em cerca de 3 s`() {
    val r = Rec(); r.move(5000, 0.12f, 1.8); r.peaks(3.2f, 4.1f, 3.6f); val pull = r.t
    while (Verdict.SNATCH !in r.verdicts && r.t < pull + 6000) r.move(62, 0.9f)
    assertEquals(listOf(Verdict.SUSPECT, Verdict.SNATCH), r.verdicts)
    assertTrue("demorou ${r.t - pull}", r.t - pull in 2800..3400)
  }

  @Test fun `arrancar e fugir de moto (vibracao menor) dispara`() {
    val r = Rec(); r.move(5000, 0.12f, 1.8); r.peaks(3.2f, 4.1f, 3.6f); r.move(4000, 0.3f, 6.0)
    assertTrue(Verdict.SNATCH in r.verdicts)
  }

  @Test fun `quem ja estava correndo nao dispara`() {
    val r = Rec(); r.move(5000, 1.0f); repeat(5) { r.peaks(3.1f, 3.0f, 2.9f); r.move(1500, 1.0f) }
    assertTrue(Verdict.SNATCH !in r.verdicts)
  }

  @Test fun `sensor acelerado por outro app nao transforma um esbarrao em suspeita`() {
    val r = Rec(step = 10L); r.hold(5000); r.peaks(3f, 3.4f, 3.6f, 3.3f, 3f); r.hold(3000)
    assertEquals(emptyList<Verdict>(), r.verdicts)
  }

  @Test fun `roubo logo depois de uma queda descartada ainda e detectado`() {
    val r = Rec(); r.hold(5000); r.hold(280, 0.1f); r.peaks(4.5f, 3.1f, 2.9f); r.hold(4000)
    r.peaks(3.2f, 4.1f, 3.6f); r.move(4000, 0.9f)
    assertEquals(Verdict.SNATCH, r.verdicts.last())
  }
}
