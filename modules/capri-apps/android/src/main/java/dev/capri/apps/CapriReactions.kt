package dev.capri.apps

import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build

/**
 * What she says when an app comes to the front, and when it has been there a long time. Only the app's
 * package is known (from usage stats): never what's on the screen.
 */
object CapriReactions {
  enum class Kind { SCROLL, VIDEO, CHAT, MUSIC, GAME }

  private val KNOWN = mapOf(
    "com.zhiliaoapp.musically" to Pair(Kind.SCROLL, "TikTok"),
    "com.ss.android.ugc.trill" to Pair(Kind.SCROLL, "TikTok"),
    "com.instagram.android" to Pair(Kind.SCROLL, "Instagram"),
    "com.twitter.android" to Pair(Kind.SCROLL, "X"),
    "com.facebook.katana" to Pair(Kind.SCROLL, "Facebook"),
    "com.reddit.frontpage" to Pair(Kind.SCROLL, "Reddit"),
    "com.google.android.youtube" to Pair(Kind.VIDEO, "YouTube"),
    "com.netflix.mediaclient" to Pair(Kind.VIDEO, "Netflix"),
    "tv.twitch.android.app" to Pair(Kind.VIDEO, "Twitch"),
    "com.disney.disneyplus" to Pair(Kind.VIDEO, "Disney+"),
    "com.whatsapp" to Pair(Kind.CHAT, "WhatsApp"),
    "org.telegram.messenger" to Pair(Kind.CHAT, "Telegram"),
    "com.discord" to Pair(Kind.CHAT, "Discord"),
    "com.spotify.music" to Pair(Kind.MUSIC, "Spotify"),
    "com.google.android.apps.youtube.music" to Pair(Kind.MUSIC, "YouTube Music")
  )

  private val OPEN_ES = mapOf(
    Kind.SCROLL to listOf("¿{app} otra vez{name}? Dale, un ratito nomás.", "Uh, {app}. Avisame si encontrás algo bueno.", "Modo scroll infinito activado. Yo te cuido el tiempo."),
    Kind.VIDEO to listOf("¿Qué vamos a ver en {app}?", "{app}. Dejame un lugarcito para mirar yo también.", "Pochoclos virtuales listos."),
    Kind.CHAT to listOf("¿Chismecito en {app}? No miro, lo prometo.", "Saludá de mi parte.", "Escribí tranqui, yo me quedo por acá."),
    Kind.MUSIC to listOf("Buena, música. Poné algo que me guste.", "{app}. Yo bailo, vos elegís.", "Que suene fuerte."),
    Kind.GAME to listOf("¿{app}? Vamos, que hoy ganamos.", "Modo gamer. Concentrate, yo hago barra.", "Si perdés, le echamos la culpa al lag.")
  )
  private val OPEN_EN = mapOf(
    Kind.SCROLL to listOf("{app} again{name}? Fine, just a little while.", "Ooh, {app}. Tell me if you find something good.", "Infinite scroll mode on. I'll keep an eye on the time."),
    Kind.VIDEO to listOf("What are we watching on {app}?", "{app}. Save me a spot, I'm watching too.", "Virtual popcorn ready."),
    Kind.CHAT to listOf("Gossip on {app}? I won't look, promise.", "Say hi from me.", "Go ahead and type, I'll hang around."),
    Kind.MUSIC to listOf("Nice, music. Play something I like.", "{app}. I dance, you pick.", "Turn it up."),
    Kind.GAME to listOf("{app}? Let's go, we win today.", "Gamer mode. Focus, I'm cheering.", "If we lose, we blame the lag.")
  )
  private val LONG_ES = listOf("Llevás {min} minutos en {app}{name}. ¿Un descansito?", "{min} minutos de {app}. Tus ojos me pidieron que te avise.", "Che, ya van {min} minutos en {app}.")
  private val LONG_EN = listOf("{min} minutes on {app}{name}. Little break?", "{min} minutes of {app}. Your eyes asked me to tell you.", "Hey, that's {min} minutes on {app} already.")

  private val IDLE_ES = listOf("Acá estoy si me necesitás.", "Tocame y vuelvo a la app.", "Paseando por tu pantalla…", "Me aburro un poquito.")
  private val IDLE_EN = listOf("I'm here if you need me.", "Tap me to go back to the app.", "Taking a walk on your screen…", "Getting a little bored.")

  data class App(val kind: Kind, val name: String)

  fun classify(pm: PackageManager, pkg: String): App? {
    KNOWN[pkg]?.let { return App(it.first, it.second) }
    return try {
      val info = pm.getApplicationInfo(pkg, 0)
      val isGame = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) info.category == ApplicationInfo.CATEGORY_GAME else false
      if (isGame) App(Kind.GAME, pm.getApplicationLabel(info).toString()) else null
    } catch (e: PackageManager.NameNotFoundException) {
      null
    }
  }

  private fun fill(line: String, app: String, name: String, min: Int = 0): String =
    line.replace("{app}", app).replace("{name}", if (name.isBlank()) "" else ", $name").replace("{min}", min.toString())

  fun onOpen(app: App, lang: String, name: String): String {
    val lines = (if (lang == "es") OPEN_ES else OPEN_EN)[app.kind] ?: return ""
    return fill(lines.random(), app.name, name)
  }

  fun longTime(app: App, minutes: Int, lang: String, name: String): String =
    fill((if (lang == "es") LONG_ES else LONG_EN).random(), app.name, name, minutes)

  fun idle(lang: String): String = (if (lang == "es") IDLE_ES else IDLE_EN).random()
}
