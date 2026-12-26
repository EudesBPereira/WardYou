package expo.modules.appblock

import android.accessibilityservice.AccessibilityService
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Fullscreen "app blocked" panel drawn by the AccessibilityService itself,
 * over TYPE_APPLICATION_OVERLAY (SYSTEM_ALERT_WINDOW) when granted, or
 * TYPE_ACCESSIBILITY_OVERLAY as a fallback — the latter needs no extra
 * permission and is exempt from background-activity-launch restrictions, so
 * it still appears even on MIUI with the "pop-up in background" permission
 * denied (where startActivity is silently swallowed — the old approach,
 * which only surfaced the screen on next open). See the class doc on show()
 * for why the application overlay is now tried FIRST — a field bug found
 * TYPE_ACCESSIBILITY_OVERLAY taking focus without ever painting a pixel.
 *
 * The action buttons don't talk to the network: they enqueue the request in
 * AppBlockPrefs and poke the JS runtime (kept alive by the shield FGS), which
 * drains the queue and calls the API with the child's own auth session.
 *
 * All UI is built programmatically — an accessibility service has no theme /
 * AppCompat inflater to lean on. Colors follow the "Guardião Sereno" brand.
 */
object AppBlockOverlay {
  private const val BRAND = 0xFF1875BE.toInt()
  private const val BRAND_SOFT = 0xFFE8F2FA.toInt()
  private const val INK = 0xFF12263A.toInt()
  private const val INK_MUTED = 0xFF5B7083.toInt()
  private const val SAFE = 0xFF1FB57A.toInt()
  private const val SCRIM = 0xE6F4F7FA.toInt() // near-opaque light scrim

  private val main = Handler(Looper.getMainLooper())
  private var current: View? = null
  private var autoDismiss: Runnable? = null

  // What the panel on screen is blocking, and since when. FIXED 2026-12-20
  // (field bug, Redmi Note 10): nothing but the 30s auto-dismiss, the "close"
  // button or the NEXT blocked app ever removed the panel -- so a guardian's
  // "liberar por 1h" arriving while it was up left it covering the (now
  // allowed) app, and even the launcher after HOME. The service needs to know
  // WHICH package the panel is for to decide whether it is still justified.
  // @Volatile: written on the main thread (show/removeCurrent), read from the
  // JS thread (setEnforcementState) and the accessibility event thread.
  @Volatile private var currentPkg: String? = null
  @Volatile private var currentIsWebsite: Boolean = false
  @Volatile private var currentIsGuard: Boolean = false
  @Volatile private var currentShownAt: Long = 0L

  /** Panel already in the window manager but not measured yet, and the show() it belongs
   *  to. Main thread only. FIXED 2026-12-26: a second show() inside that gap (the
   *  uninstall prompt raises the guard AND the app block) knew nothing of the first
   *  view; when both finished, one lost its reference and covered the phone until a
   *  reboot -- no timer and no "Close" could reach it. */
  private var pending: View? = null
  private var showSeq = 0

  /** Package the panel on screen is blocking (null = no panel up). */
  fun currentPackage(): String? = currentPkg

  /** True when the panel on screen is there for a blocked WEBSITE, not for the
   *  app itself -- its justification is the website list, not the app rules. */
  fun currentIsWebsite(): Boolean = currentIsWebsite

  /** True when the panel on screen is the Settings-guard panel (the child
   *  tried to open a screen that turns the protection off): there is no
   *  "blocked app" to re-evaluate, it is justified while enforcement is on. */
  fun currentIsGuard(): Boolean = currentIsGuard

  /** Milliseconds since the panel on screen finished rendering (0 = none). */
  fun currentAgeMs(): Long = if (currentPkg == null) 0L else System.currentTimeMillis() - currentShownAt

  private const val LOG_TAG = "AppBlockOverlay"

  /**
   * FIXED 2026-09-11 (achado de QA, Redmi Note 10 / MIUI, Android 12).
   *
   * Medido em campo com `dumpsys window windows` no instante exato do
   * bloqueio: a janela TYPE_ACCESSIBILITY_OVERLAY (valor 2032 -- confirmado
   * no fonte do AOSP, `FIRST_SYSTEM_WINDOW+32`; NAO e o TYPE_APPLICATION_OVERLAY
   * como uma leitura inicial do dump sugeriu) pedia o tamanho certo
   * (`Requested w=1080 h=2270`) e tinha `mFrame` de tela cheia -- por isso
   * intercepta toque corretamente, e um toque no icone do launcher por baixo
   * nao abria o app -- mas a **Surface** real ficava `[0,0][0,0]`, com
   * `mDrawState=HAS_DRAWN` e `isVisible=true` mesmo assim. Ou seja: o sistema
   * considera que "ja desenhou" e "esta visivel", so que numa superficie de
   * area zero. `addView()` nao lanca excecao nesse cenario -- o antigo
   * `try/catch` chamava isso de sucesso.
   *
   * Essa e a chave do porque isto nunca foi percebido: TYPE_ACCESSIBILITY_OVERLAY
   * e o PRIMEIRO tipo tentado, incondicional (nao depende de nenhuma
   * permissao), e o loop so caia para TYPE_APPLICATION_OVERLAY se o primeiro
   * LANÇASSE. Como ele nunca lançava -- so falhava em desenhar -- o segundo
   * caminho, o unico que exige `SYSTEM_ALERT_WINDOW`, NUNCA CHEGOU A RODAR
   * neste aparelho. E plausivel que o bloqueio de app em si nunca tenha
   * disparado antes de hoje a noite (a Acessibilidade so foi ligada agora),
   * entao este e o primeiro teste real deste caminho inteiro.
   *
   * Duas mudancas, uma cautelar e uma corretiva:
   *  1. Reordenado: TYPE_APPLICATION_OVERLAY primeiro quando a permissao
   *     existe. E o tipo usado por incontaveis apps de "bolha"/overlay
   *     flutuante havera muito mais testado em ROMs de fabricante do que o
   *     tipo de acessibilidade, que e nicho. TYPE_ACCESSIBILITY_OVERLAY vira
   *     o FALLBACK, para aparelhos sem a permissao de sobreposicao.
   *  2. Verificacao de renderizacao com `view.post` (mede `width`/`height`
   *     depois do layout) antes de declarar sucesso -- e se o `post` nem
   *     rodar em 400ms (a mesma classe de falha, sem excecao nenhuma),
   *     tambem conta como falha em vez de travar aqui para sempre. **Limite
   *     conhecido, documentado para nao virar falsa garantia**: isto mede o
   *     LAYOUT da View (measure/layout), nao a Surface do compositor -- o
   *     bug medido em campo tinha layout correto e Surface zerada, e uma
   *     verificacao so de `width`/`height` PODE não pegar exatamente essa
   *     variante. E por isso a mudanca 1 (nao depender de detectar a falha,
   *     e sim evitar o caminho comprovadamente ruim) e a que realmente
   *     resolve o caso medido; a verificacao aqui e rede de seguranca para
   *     outros aparelhos, nao a correcao principal.
   */
  fun show(
    service: AccessibilityService,
    pkg: String,
    label: String,
    onShown: (() -> Unit)? = null,
    website: Boolean = false,
    guard: Boolean = false,
    outOfTime: String? = null,
  ) {
    main.post {
      // Backstop (Home kick) runs after the add attempt regardless of outcome,
      // so enforcement never depends on the overlay rendering. Guarded so it
      // fires exactly once even across the fallback paths below.
      var backstopRan = false
      val runBackstop = {
        if (!backstopRan) {
          backstopRan = true
          try { onShown?.invoke() } catch (e: Exception) { /* ignore */ }
        }
      }
      removeCurrent(service)
      val seq = ++showSeq
      val wm = service.getSystemService(Context.WINDOW_SERVICE) as WindowManager
      // Preferido: application overlay (SYSTEM_ALERT_WINDOW) -- o caminho
      // testado em campo por milhoes de outros apps. Fallback: accessibility
      // overlay, para aparelhos sem essa permissao concedida -- continua sem
      // exigir nada extra, so deixou de ser o PRIMEIRO depois do achado acima.
      val types = mutableListOf<Int>()
      if (canDrawOverlays(service)) {
        val appOverlay =
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
          else
            @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE
        types.add(appOverlay)
      }
      types.add(WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY)

      fun typeName(type: Int) =
        if (type == WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY) "a11y-overlay" else "app-overlay"

      fun tryType(index: Int, lastError: String) {
        if (index >= types.size) {
          // Every window overlay failed to actually render (some HyperOS
          // builds). Last resort: a full-screen-intent notification — the
          // incoming-call mechanism, which OEMs DO allow to present UI from
          // the background (unlike a plain startActivity). It surfaces
          // app/blocked.tsx automatically, no tap.
          current = null // never break enforcement over UI
          // The guard panel has no "blocked app" screen to fall back to (that
          // route says "<label> is not allowed") -- the Back+Home kick is its enforcement.
          val fsi = if (guard) false else fireFullScreenIntent(service, pkg, label)
          val result = if (fsi) "fullscreen-intent" else "failed: $lastError"
          Log.w(LOG_TAG, "todos os overlays falharam em renderizar, resultado=$result pkg=$pkg")
          AppBlockPrefs.setLastOverlayResult(service, result)
          runBackstop() // the Home kick is the only block left; run it now
          return
        }
        val type = types[index]
        val name = typeName(type)
        try {
          // build() inside the try: a failure constructing the panel (missing
          // resource on an odd OEM/locale, etc.) used to escape this main-thread
          // Runnable and crash the process; now it just falls through to the
          // next window type / the Home-kick backstop.
          val view = build(service, pkg, label, guard, website, outOfTime)
          val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            type,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
          )
          wm.addView(view, lp)
          pending = view
          Log.i(LOG_TAG, "addView OK para $name pkg=$pkg -- verificando se realmente desenhou")
          var verificado = false
          val timeout = Runnable {
            if (verificado) return@Runnable
            verificado = true
            if (seq != showSeq) { // replaced or hidden meanwhile: removeCurrent took the view
              runBackstop()
              return@Runnable
            }
            pending = null
            Log.w(LOG_TAG, "$name: post() nunca rodou em 400ms -- tratando como falha de render")
            try { wm.removeView(view) } catch (e: Exception) { /* ignore */ }
            tryType(index + 1, "$name: post nunca rodou")
          }
          main.postDelayed(timeout, 400L)
          view.post {
            if (verificado) return@post
            verificado = true
            main.removeCallbacks(timeout)
            if (seq != showSeq) {
              runBackstop()
              return@post
            }
            pending = null
            if (view.width > 0 && view.height > 0) {
              Log.i(LOG_TAG, "$name mediu ${view.width}x${view.height} pkg=$pkg -- declarando sucesso (ver limite documentado acima)")
              current = view
              currentPkg = pkg
              currentIsWebsite = website
              currentIsGuard = guard
              currentShownAt = System.currentTimeMillis()
              // The guard panel covers the launcher after the Home kick, so it
              // is short-lived (6s; the "Fechar" button still works).
              scheduleDismiss(service, if (guard) 6_000L else 30_000L)
              // Self-diagnostic: record which window path actually rendered so
              // the setup screen (and the guardian's device via heartbeat) can
              // confirm the overlay works, instead of relying on "did addView
              // throw?" -- see the class doc above for why that was never enough.
              AppBlockPrefs.setLastOverlayResult(service, name)
              runBackstop() // kick Home as backstop, now that the overlay is attached
            } else {
              Log.w(LOG_TAG, "$name addView OK mas dimensao ZERO (${view.width}x${view.height}) -- tratando como falha de render, tentando proximo tipo")
              try { wm.removeView(view) } catch (e: Exception) { /* ignore */ }
              tryType(index + 1, "$name: dimensao zero apos layout")
            }
          }
        } catch (e: Exception) {
          val erro = e.javaClass.simpleName + ": " + (e.message ?: "")
          Log.w(LOG_TAG, "$name addView lancou: $erro")
          tryType(index + 1, "$name: $erro")
        }
      }

      tryType(0, "no window type available")
    }
  }

  private const val FSI_CHANNEL = "wardyou_blocked_fullscreen"
  private const val FSI_NOTIF_ID = 4212

  private fun fireFullScreenIntent(context: Context, pkg: String, label: String): Boolean {
    return try {
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      // Result, not intent: on Android 14+ USE_FULL_SCREEN_INTENT is revoked by
      // default for apps Play does not classify as call/alarm; without it this
      // last-resort path degrades to a plain heads-up and shows nothing.
      if (Build.VERSION.SDK_INT >= 34 && !nm.canUseFullScreenIntent()) {
        Log.w(LOG_TAG, "USE_FULL_SCREEN_INTENT NEGADA (Android 14+) -- ultimo recurso do painel nao funcionara")
      }
      if (Build.VERSION.SDK_INT >= 26) {
        val ch = NotificationChannel(FSI_CHANNEL, AppBlockLang.text(context, R.string.app_block_blocked_channel), NotificationManager.IMPORTANCE_HIGH)
        nm.createNotificationChannel(ch)
      }
      val uri = android.net.Uri.parse(
        "wardyou://blocked?pkg=${android.net.Uri.encode(pkg)}&label=${android.net.Uri.encode(label)}",
      )
      val activityIntent = Intent(Intent.ACTION_VIEW, uri).apply {
        setPackage(context.packageName)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      }
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      val pi = PendingIntent.getActivity(context, 1, activityIntent, flags)
      val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
        .takeIf { it != 0 } ?: context.resources.getIdentifier("ic_launcher", "mipmap", context.packageName)
      val builder = if (Build.VERSION.SDK_INT >= 26)
        android.app.Notification.Builder(context, FSI_CHANNEL)
      else
        @Suppress("DEPRECATION") android.app.Notification.Builder(context)
      val notif = builder
        .setContentTitle(AppBlockLang.text(context, R.string.app_block_overlay_title))
        .setContentText(AppBlockLang.text(context, R.string.app_block_overlay_body, label))
        .setSmallIcon(icon)
        .setCategory(android.app.Notification.CATEGORY_CALL)
        .setPriority(@Suppress("DEPRECATION") android.app.Notification.PRIORITY_MAX)
        .setAutoCancel(true)
        .setFullScreenIntent(pi, true)
        .build()
      nm.notify(FSI_NOTIF_ID, notif)
      true
    } catch (e: Exception) {
      false
    }
  }

  private fun canDrawOverlays(context: Context): Boolean {
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) android.provider.Settings.canDrawOverlays(context)
      else true
    } catch (e: Exception) {
      false
    }
  }

  fun hide(service: AccessibilityService) {
    main.post { removeCurrent(service) }
  }

  /** Same as [hide], but logs WHY (result, not intent -- see CLAUDE.md) under
   *  the `wardyou-parental` tag so the field log shows the panel coming down. */
  fun hide(service: AccessibilityService, reason: String) {
    val pkg = currentPkg
    main.post {
      val had = current != null
      removeCurrent(service)
      Log.i("wardyou-parental", "overlay recolhido pkg=$pkg motivo=$reason removido=$had")
    }
  }

  private fun scheduleDismiss(service: AccessibilityService, delayMs: Long) {
    autoDismiss?.let { main.removeCallbacks(it) }
    val r = Runnable { removeCurrent(service) }
    autoDismiss = r
    main.postDelayed(r, delayMs)
  }

  private fun removeCurrent(service: AccessibilityService) {
    autoDismiss?.let { main.removeCallbacks(it) }
    autoDismiss = null
    showSeq++ // whatever is still being measured is no longer wanted
    for (v in listOfNotNull(current, pending)) {
      try {
        (service.getSystemService(Context.WINDOW_SERVICE) as WindowManager).removeView(v)
      } catch (e: Exception) {
        // already gone
      }
    }
    current = null
    pending = null
    currentPkg = null
    currentIsWebsite = false
    currentIsGuard = false
    currentShownAt = 0L
  }

  private fun build(
    service: AccessibilityService,
    pkg: String,
    label: String,
    guard: Boolean,
    website: Boolean,
    outOfTime: String?,
  ): View {
    val ctx: Context = service
    val d = ctx.resources.displayMetrics.density
    fun dp(v: Int) = (v * d).toInt()

    val root = LinearLayout(ctx).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setBackgroundColor(SCRIM)
      setPadding(dp(24), dp(24), dp(24), dp(24))
      isClickable = true // swallow touches — nothing leaks to the app behind
    }

    val card = LinearLayout(ctx).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      background = GradientDrawable().apply {
        setColor(Color.WHITE)
        cornerRadius = dp(28).toFloat()
      }
      setPadding(dp(24), dp(28), dp(24), dp(24))
    }

    // Brand badge: the real WardYou launcher icon (not an emoji) — it's the app's
    // own identity the child already recognises on the home screen.
    val badge = android.widget.ImageView(ctx).apply {
      val icon = try {
        ctx.packageManager.getApplicationIcon(ctx.packageName)
      } catch (e: Exception) {
        null
      }
      if (icon != null) setImageDrawable(icon)
      background = GradientDrawable().apply {
        setColor(BRAND_SOFT)
        cornerRadius = dp(44).toFloat()
      }
      setPadding(dp(14), dp(14), dp(14), dp(14))
      layoutParams = LinearLayout.LayoutParams(dp(88), dp(88))
    }
    card.addView(badge)

    card.addView(TextView(ctx).apply {
      text = AppBlockLang.text(ctx, when {
        guard -> R.string.app_block_guard_title
        website -> R.string.app_block_site_title
        outOfTime != null -> R.string.app_block_time_title
        else -> R.string.app_block_overlay_title
      })
      textSize = 24f
      setTextColor(INK)
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      gravity = Gravity.CENTER
      setPadding(0, dp(16), 0, 0)
    })

    card.addView(TextView(ctx).apply {
      text = when {
        guard -> AppBlockLang.text(ctx, R.string.app_block_guard_body)
        website -> AppBlockLang.text(ctx, R.string.app_block_site_body)
        outOfTime == "app" -> AppBlockLang.text(ctx, R.string.app_block_time_body_app, label)
        outOfTime == "ent" -> AppBlockLang.text(ctx, R.string.app_block_time_body_ent)
        outOfTime != null -> AppBlockLang.text(ctx, R.string.app_block_time_body_day)
        else -> AppBlockLang.text(ctx, R.string.app_block_overlay_body, label)
      }
      textSize = 15f
      setTextColor(INK_MUTED)
      gravity = Gravity.CENTER
      setPadding(0, dp(8), 0, dp(20))
    })

    // Sent confirmation (hidden until an action succeeds)
    val sent = TextView(ctx).apply {
      text = AppBlockLang.text(ctx, R.string.app_block_overlay_sent)
      textSize = 16f
      setTextColor(SAFE)
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      gravity = Gravity.CENTER
      background = GradientDrawable().apply {
        setColor(0xFFE7F8F0.toInt())
        cornerRadius = dp(20).toFloat()
      }
      setPadding(dp(16), dp(14), dp(16), dp(14))
      visibility = View.GONE
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT,
      )
    }
    card.addView(sent)

    fun pill(bg: Int, fg: Int, textStr: String, bold: Boolean = true, stroke: Boolean = false) =
      TextView(ctx).apply {
        text = textStr
        textSize = 16f
        setTextColor(fg)
        if (bold) typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        gravity = Gravity.CENTER
        background = GradientDrawable().apply {
          setColor(bg)
          cornerRadius = dp(20).toFloat()
          if (stroke) setStroke(dp(1), 0xFFD4DEE7.toInt())
        }
        setPadding(dp(16), dp(14), dp(16), dp(14))
      }

    fun markSent(vararg toHide: View) {
      toHide.forEach { it.visibility = View.GONE }
      sent.visibility = View.VISIBLE
      scheduleDismiss(service, 2500L)
    }

    // Extra-time chips (hidden behind the "ask time" button)
    val chipsRow = LinearLayout(ctx).apply {
      orientation = LinearLayout.HORIZONTAL
      visibility = View.GONE
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT,
      ).apply { topMargin = dp(10) }
    }

    val askAccess = pill(BRAND, Color.WHITE, AppBlockLang.text(ctx, R.string.app_block_overlay_ask_access)).apply {
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT,
      )
    }
    val askTime = pill(Color.WHITE, BRAND, AppBlockLang.text(ctx, R.string.app_block_overlay_ask_time), stroke = true).apply {
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT,
      ).apply { topMargin = dp(10) }
    }

    askAccess.setOnClickListener {
      AppBlockPrefs.queuePendingRequest(ctx, "access", pkg, label, null)
      AppBlockEventBus.poke()
      AppBlockRequestService.start(ctx)
      markSent(askAccess, askTime, chipsRow)
    }

    askTime.setOnClickListener {
      chipsRow.visibility = if (chipsRow.visibility == View.VISIBLE) View.GONE else View.VISIBLE
    }

    for (minutes in intArrayOf(15, 30, 60)) {
      val chip = pill(BRAND_SOFT, BRAND, "$minutes " + AppBlockLang.text(ctx, R.string.app_block_overlay_min)).apply {
        layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
          if (minutes != 15) leftMargin = dp(8)
        }
      }
      chip.setOnClickListener {
        AppBlockPrefs.queuePendingRequest(ctx, "extra", null, null, minutes)
        AppBlockEventBus.poke()
        AppBlockRequestService.start(ctx)
        markSent(askAccess, askTime, chipsRow)
      }
      chipsRow.addView(chip)
    }

    // Only offer what would actually open it. The guard panel and a blocked
    // website have nothing to "ask for" (allowing the browser does not allow the
    // site), and extra time only lifts the daily / entertainment limits.
    if (!guard && !website) {
      card.addView(askAccess)
      if (outOfTime == "day" || outOfTime == "ent") {
        card.addView(askTime)
        card.addView(chipsRow)
      }
    }

    val close = TextView(ctx).apply {
      text = AppBlockLang.text(ctx, R.string.app_block_overlay_close)
      textSize = 15f
      setTextColor(BRAND)
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      gravity = Gravity.CENTER
      setPadding(dp(16), dp(16), dp(16), dp(4))
      setOnClickListener { removeCurrent(service) }
    }
    card.addView(close)

    root.addView(card, LinearLayout.LayoutParams(
      LinearLayout.LayoutParams.MATCH_PARENT,
      LinearLayout.LayoutParams.WRAP_CONTENT,
    ))
    return root
  }
}
