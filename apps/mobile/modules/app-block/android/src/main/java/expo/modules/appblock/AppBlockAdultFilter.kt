package expo.modules.appblock

import android.content.Context
import android.util.Log
import java.io.BufferedInputStream
import java.text.Normalizer

/**
 * "Bloquear conteudo adulto": one guardian switch backed by ~950k adult domains
 * shipped in the APK (assets/wardyou_adult_domains.bin, built by
 * scripts/build-adult-list.mjs). Mirrors the tested spec in
 * src/features/parental/websiteBlocking.ts (adultHostHash, hostLookupKeys,
 * hostHasAdultKeyword, isAdultSearch) LINE FOR LINE -- change one, change the
 * other.
 *
 * Asset: "WYA1" | u32 BE count | LEB128 deltas of sorted 40-bit fingerprints
 * (FNV-1a 64 of the domain, top 40 bits). Decoded once into a sorted LongArray
 * (~7.6 MB) and binary-searched. Loaded OFF the accessibility thread: until it
 * is ready, only the keyword checks run (never a stall on the UI thread).
 */
object AppBlockAdultFilter {
  private const val TAG = "wardyou-a11y"
  private const val ASSET = "wardyou_adult_domains.bin"

  @Volatile private var fingerprints: LongArray? = null
  @Volatile private var loading = false

  private const val FNV_OFFSET = -0x340d631b7bdddcdbL // 0xcbf29ce484222325
  private const val FNV_PRIME = 0x100000001b3L

  /** FNV-1a 64 over the UTF-8 bytes, top 40 bits. Same vectors as the TS test. */
  fun hash(host: String): Long {
    var h = FNV_OFFSET
    for (b in host.toByteArray(Charsets.UTF_8)) {
      h = h xor (b.toLong() and 0xffL)
      h *= FNV_PRIME // Long overflow == mod 2^64
    }
    return h ushr 24
  }

  fun normalizeListDomain(raw: String): String? {
    val d = raw.trim().lowercase().removePrefix("www.").trimEnd('.')
    if (d.isEmpty() || d.startsWith("#") || !d.contains('.') || d.any { it.isWhitespace() }) return null
    return d
  }

  fun hostLookupKeys(host: String): List<String> {
    val h = normalizeListDomain(host) ?: return emptyList()
    val labels = h.split('.')
    val out = ArrayList<String>(labels.size)
    for (i in 0..labels.size - 2) out.add(labels.subList(i, labels.size).joinToString("."))
    return out
  }

  private val ADULT_HOST_WORDS = listOf("porn", "xxx", "hentai", "xvideos", "xnxx")

  fun hostHasAdultKeyword(host: String): Boolean {
    val h = host.lowercase()
    return ADULT_HOST_WORDS.any { h.contains(it) }
  }

  private val ADULT_SEARCH_PREFIXES = listOf("porn", "hentai", "xvideo", "xnxx", "pornhub", "onlyfans", "camgirl")
  private val ADULT_SEARCH_WORDS = setOf(
    "xxx", "nudes", "nsfw", "milf", "rule34",
    "putaria", "safadas", "safada",
    "follando", "tetonas", "culonas",
  )
  /** Other alphabets, matched anywhere (see websiteBlocking.ts). */
  private val ADULT_SEARCH_OTHER_SCRIPTS =
    listOf("порно", "хентай", "ポルノ", "エロ動画", "色情", "포르노", "야동", "إباحي", "πορνο", "פורנו", "पोर्न")

  private fun decodeQuery(s: String): String = try {
    java.net.URLDecoder.decode(s, "UTF-8")
  } catch (e: Exception) {
    s
  }
  private val URLISH = Regex("^([a-z][a-z0-9+.-]*://)?[^\\s/?#]+\\.[^\\s/?#]+")
  private val PCT = Regex("%[0-9a-f]{2}")
  private val QSEP = Regex("[&=+_]")
  private val MARK = Regex("\\p{M}")
  private val NON_WORD = Regex("[^a-z0-9]+")

  fun isAdultSearch(rawBarText: String?): Boolean {
    if (rawBarText.isNullOrEmpty()) return false
    val decoded = decodeQuery(rawBarText.lowercase())
    if (ADULT_SEARCH_OTHER_SCRIPTS.any { decoded.contains(it) }) return true
    var text = rawBarText.lowercase()
    val q = text.indexOf('?')
    if (q >= 0 && URLISH.containsMatchIn(text)) {
      text = text.substring(q + 1).replace(PCT, " ").replace(QSEP, " ")
    } else if (!text.trim().any { it.isWhitespace() }) {
      if (text.contains('.')) return false
    }
    val words = Normalizer.normalize(text, Normalizer.Form.NFD)
      .replace(MARK, "")
      .split(NON_WORD)
      .filter { it.isNotEmpty() }
    return words.any { w -> ADULT_SEARCH_WORDS.contains(w) || ADULT_SEARCH_PREFIXES.any { w.startsWith(it) } }
  }

  /** Listed domain (or a subdomain of one), or an unambiguous keyword. */
  fun isAdultHost(context: Context, host: String): Boolean {
    if (hostHasAdultKeyword(host)) return true
    val list = fingerprints
    if (list == null) {
      preload(context)
      return false
    }
    return hostLookupKeys(host).any { java.util.Arrays.binarySearch(list, hash(it)) >= 0 }
  }

  fun isReady(): Boolean = fingerprints != null

  /** Decodes the asset on a background thread (idempotent). */
  fun preload(context: Context) {
    if (fingerprints != null || loading) return
    loading = true
    val app = context.applicationContext
    Thread({
      val t0 = System.currentTimeMillis()
      try {
        val arr = decode(app)
        fingerprints = arr
        // Self-test: the Kotlin hash must equal the TS spec / generator, or every
        // lookup silently misses. Vectors from websiteBlocking.test.ts.
        val vectorsOk = hash("pornhub.com") == 770578754079L && hash("example.com") == 375411598158L
        val listed = java.util.Arrays.binarySearch(arr, hash("pornhub.com")) >= 0
        Log.i(
          TAG,
          "adulto lista carregada n=${arr.size} em ${System.currentTimeMillis() - t0}ms " +
            "autoteste=${if (vectorsOk && listed) "ok" else "FALHOU(hash=$vectorsOk lista=$listed)"}",
        )
      } catch (e: Exception) {
        Log.e(TAG, "adulto lista FALHOU ao carregar: ${e.javaClass.simpleName} ${e.message}")
      } finally {
        loading = false
      }
    }, "wardyou-adult-list").start()
  }

  private fun decode(context: Context): LongArray {
    BufferedInputStream(context.assets.open(ASSET), 64 * 1024).use { input ->
      val magic = ByteArray(4)
      if (input.read(magic) != 4 || String(magic, Charsets.US_ASCII) != "WYA1") error("cabecalho invalido")
      var count = 0
      repeat(4) { count = (count shl 8) or input.read() }
      val out = LongArray(count)
      var prev = 0L
      for (i in 0 until count) {
        var shift = 0
        var delta = 0L
        while (true) {
          val b = input.read()
          if (b < 0) error("asset truncado em $i/$count")
          delta = delta or ((b and 0x7f).toLong() shl shift)
          if (b and 0x80 == 0) break
          shift += 7
        }
        prev += delta
        out[i] = prev
      }
      return out
    }
  }
}
