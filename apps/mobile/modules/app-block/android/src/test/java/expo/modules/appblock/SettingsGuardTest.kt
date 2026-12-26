package expo.modules.appblock

import expo.modules.appblock.AppBlockSettingsGuard.KIND_INSTALLER
import expo.modules.appblock.AppBlockSettingsGuard.KIND_SETTINGS
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Same cases as settingsGuard.test.ts ("any language"): the two must agree. */
class SettingsGuardTest {
  private val description = listOf("Lets WardYou apply the app usage limits and blocked websites set by the guardian.")
  private val admin = listOf("Prevents WardYou from being uninstalled or disabled without the guardians knowing.")
  private val de = AppBlockSettingsGuard.SystemLabels(
    danger = listOf("Beenden erzwingen", "Deinstallieren", "Deaktivieren", "Speicherinhalt löschen"),
    deactivate = listOf("Diese App zur Geräteverwaltung deaktivieren"),
    serviceTemplates = listOf("%1\$s verwenden", "%1\$s beenden?"),
    uninstall = listOf("Deinstallieren", "Möchtest du diese App deinstallieren?"),
    confirmTitles = listOf("Beenden erzwingen?", "App-Daten löschen?"),
    confirmBodies = listOf("Wenn du das Beenden einer App erzwingst, funktioniert sie möglicherweise nicht mehr richtig."),
  )

  private fun see(vararg texts: String, kind: String = KIND_SETTINGS, trusted: Boolean = false, sys: AppBlockSettingsGuard.SystemLabels = de) =
    AppBlockSettingsGuard.decide(texts.toList(), kind, description, admin, trusted, sys)

  @Test fun dangerousScreensInGerman() {
    assertEquals("app-info", see("App-Info", "WardYou", "Beenden erzwingen"))
    assertEquals("accessibility", see("WardYou Protection verwenden", "Optionen"))
    assertEquals("accessibility", see("WardYou Protection beenden?", "Abbrechen"))
    assertEquals("device-admin", see("WardYou", admin[0], "Diese App zur Geräteverwaltung deaktivieren"))
    assertEquals("uninstall", see("WardYou", "Möchtest du diese App deinstallieren?", kind = KIND_INSTALLER))
  }

  @Test fun restOfSettingsStaysOpen() {
    assertNull(see("Bedienungshilfen", "WardYou Protection", "TalkBack"))
    assertNull(see("WLAN", "Beenden erzwingen"))
    assertNull(see("WardYou", "Benachrichtigungen deaktivieren"))
    assertNull(see("WardYou", "Möchtest du diese App installieren?", kind = KIND_INSTALLER))
  }

  @Test fun trustedPageOpensButConfirmationIsRefused() {
    assertNull(see("App-Info", "WardYou", "Beenden erzwingen", trusted = true))
    assertEquals("confirm", see("Beenden erzwingen?", "OK", trusted = true))
    assertEquals("confirm", see(de.confirmBodies[0], trusted = true))
  }

  @Test fun japaneseAndNoSystemLabels() {
    val ja = AppBlockSettingsGuard.SystemLabels(danger = listOf("強制停止"), serviceTemplates = listOf("%1\$s を使用"))
    assertEquals("app-info", see("WardYou", "強制停止", sys = ja))
    assertEquals("accessibility", see("WardYou Protection を使用", sys = ja))
    assertEquals("app-info", see("WardYou", "Forçar parada", sys = AppBlockSettingsGuard.SystemLabels()))
  }
}
