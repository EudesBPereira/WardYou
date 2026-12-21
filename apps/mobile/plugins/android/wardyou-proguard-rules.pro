# Regras R8/ProGuard do WardYou (release). Injetadas em android/app/proguard-rules.pro
# por plugins/withAndroidShrink.js a cada prebuild -- NAO edite o arquivo gerado.
#
# Contexto: R8 foi ligado (minify + shrinkResources) para a politica de otimizacao
# de DEX da Play (prazo 2027-02-15; docs/store/google-play-readiness.md, R4).
# A regra geral: bibliotecas do ecossistema RN/Expo/Firebase/Play Services embarcam
# `consumerProguardFiles`; aqui ficam so (1) o codigo PROPRIO que e referenciado por
# nome (manifesto, reflexao, prefs persistidas) e (2) redundancias baratas para
# o que quebra em silencio no aparelho e nao na compilacao.
#
# Para depurar um crash de release: o `mapping.txt` do build fica em
# android/app/build/outputs/mapping/release/ (o AAB da Play o recebe junto).

# ---------------------------------------------------------------------------
# Atributos usados por reflexao/serializacao e por stack traces legiveis.
# ---------------------------------------------------------------------------
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,Exceptions
# Numero de linha nos stack traces (Play vitals / logcat) sem expor o nome do arquivo.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# ---------------------------------------------------------------------------
# Modulo nativo proprio: expo.modules.appblock.*
# Tudo e referenciado de fora do grafo Kotlin: AccessibilityService,
# 3 servicos FGS, DeviceAdminReceiver, BootReceiver e o receptor de geofence vem
# do AndroidManifest do modulo (o AAPT2 ja gera keep para componentes, mas o
# modulo tambem e achado por NOME via expo-module.config.json ->
# ExpoModulesPackageList e usa singletons/EventBus/SharedPreferences entre
# processo do servico e da ponte JS). O modulo e pequeno: manter inteiro custa
# pouco e evita um bug que so aparece com o aparelho do filho travado.
# Nota: AppOpsManager.checkOpNoThrow (reflexao em AppBlockModule) e classe do
# framework (android.jar); o R8 nunca renomeia classe de plataforma -- sem regra.
# ---------------------------------------------------------------------------
-keep class expo.modules.appblock.** { *; }

# ---------------------------------------------------------------------------
# Aplicativo (MainApplication/MainActivity vem do manifesto; BuildConfig e lido
# por reflexao por partes do RN/Expo).
# ---------------------------------------------------------------------------
-keep class com.wardyou.app.BuildConfig { *; }

# ---------------------------------------------------------------------------
# React Native / Hermes / JNI (fbjni). O RN ja traz regras de consumidor; estas
# sao redundantes de proposito: o sintoma de faltar uma e crash nativo na
# inicializacao (JNI procura classe/metodo por nome), nunca erro de build.
# ---------------------------------------------------------------------------
-keep class com.facebook.hermes.unicode.** { *; }
-keep class com.facebook.jni.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }
-keep class com.facebook.react.fabric.** { *; }
-keep,allowobfuscation @interface com.facebook.proguard.annotations.DoNotStrip
-keep,allowobfuscation @interface com.facebook.proguard.annotations.KeepGettersAndSetters
-keep @com.facebook.proguard.annotations.DoNotStrip class *
-keepclassmembers class * {
  @com.facebook.proguard.annotations.DoNotStrip *;
  @com.facebook.common.internal.DoNotStrip *;
}
-keepclassmembers @com.facebook.proguard.annotations.KeepGettersAndSetters class * {
  void set*(***);
  *** get*();
}
# Metodos expostos ao JS via @ReactMethod / @ReactProp (modulos de terceiros ainda no bridge).
-keepclassmembers class * {
  @com.facebook.react.bridge.ReactMethod *;
  @com.facebook.react.uimanager.annotations.ReactProp *;
  @com.facebook.react.uimanager.annotations.ReactPropGroup *;
}

# ---------------------------------------------------------------------------
# Reanimated / Worklets (JNI + classes achadas por nome do lado C++).
# ---------------------------------------------------------------------------
-keep class com.swmansion.reanimated.** { *; }
-keep class com.swmansion.worklets.** { *; }

# ---------------------------------------------------------------------------
# Expo Modules: Records (campos lidos por reflexao Kotlin), Enumerable, SharedObject,
# Services e Module.definition(). expo-modules-core ja embarca estas via consumer
# rules; repetidas para sobreviver a uma mudanca de versao do SDK.
# ---------------------------------------------------------------------------
-keep class * implements expo.modules.kotlin.records.Record { *; }
-keep class * extends expo.modules.kotlin.sharedobjects.SharedObject
-keep enum * implements expo.modules.kotlin.types.Enumerable { *; }
-keep @expo.modules.core.interfaces.DoNotStrip class *
-keepclassmembers class * { @expo.modules.core.interfaces.DoNotStrip *; }
-keepnames class kotlin.Pair

# ---------------------------------------------------------------------------
# expo-task-manager + expo-location: o consumidor de tarefa (presenca em segundo
# plano / trajeto) e gravado em SharedPreferences como NOME DE CLASSE e recriado
# com Class.forName + getDeclaredConstructor apos o processo morrer. Renomear
# essa classe faz a tarefa de localizacao nao reviver depois de um kill.
# ---------------------------------------------------------------------------
-keep class expo.modules.taskManager.** { *; }
-keep class expo.modules.location.taskConsumers.** { *; }
-keep class expo.modules.location.services.** { *; }

# Headless app loader: TaskService.executeTask() (job/broadcast com o processo FRIO,
# ex.: logo apos `adb install -r`/update da Play) faz
# AppLoaderProvider.getLoader("react-native-headless") -> Class.forName(<nome lido do
# <meta-data org.unimodules.core.AppLoader#react-native-headless> do manifesto>).
# Nada no grafo de codigo referencia RNHeadlessAppLoader (so uma string do manifesto),
# entao o R8 REMOVIA a classe (confirmado em mapping/release/usage.txt). getLoader()
# devolvia null e TaskService.java:426 (`getAppLoader().loadApp(...)`) estourava NPE no
# JobService: "WardYou parou" no aparelho da crianca. O construtor tem
# @DoNotStrip, mas a CLASSE nao, entao o -keep @DoNotStrip do expo-modules-core nao a pega.
# Sem esta regra a localizacao em segundo plano (presenca/viagem) so funciona enquanto o
# processo ja esta vivo.
-keep class expo.modules.adapters.react.apploader.** { *; }
-keep class expo.modules.apploader.** { *; }

# ---------------------------------------------------------------------------
# expo-notifications: NotificationRequest/Content sao persistidos por
# serializacao Java (Base64Serialization / ObjectInputStream) para notificacoes
# agendadas; nomes de classe e campos precisam ser estaveis entre builds.
# Tambem cobre o servico FCM, achado pelo manifesto.
# ---------------------------------------------------------------------------
-keep class expo.modules.notifications.** { *; }
-keepclassmembers class * implements java.io.Serializable {
  static final long serialVersionUID;
  private static final java.io.ObjectStreamField[] serialPersistentFields;
  private void writeObject(java.io.ObjectOutputStream);
  private void readObject(java.io.ObjectInputStream);
  java.lang.Object writeReplace();
  java.lang.Object readResolve();
}

# ---------------------------------------------------------------------------
# expo-image-picker / recorte de imagem: ExpoCropImageActivity usa reflexao do
# CropImageView (android-image-cropper embutido).
# ---------------------------------------------------------------------------
-keep class expo.modules.imagepicker.** { *; }

# ---------------------------------------------------------------------------
# react-native-maps / Google Maps / Play Services (inclusive Geofencing e
# FusedLocation usados pelo modulo nativo): a Google distribui as regras de
# consumidor junto com o AAR; so evitamos avisos de classes opcionais.
# ---------------------------------------------------------------------------
-keep class com.rnmaps.** { *; }
-dontwarn com.google.android.gms.**

# ---------------------------------------------------------------------------
# socket.io-client e o resto do trafego de rede do app e JavaScript (Hermes),
# nao ha OkHttp/Engine.IO nativo proprio alem do OkHttp do RN, que traz suas
# regras. Avisos opcionais de bibliotecas de TLS alternativas:
# ---------------------------------------------------------------------------
-dontwarn org.bouncycastle.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
