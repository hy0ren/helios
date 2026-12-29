<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.light.webp"><img src="assets/hero.webp" width="100%" alt="24 saat boyunca Helios şehri: güneş masanın saatinde dolaşır, gün ışığı binaların üzerinden geçer ve gece gelir"></picture>

<h1 align="center">Kendi yapay zekâ merkeziniz, kendi Mac’inizde</h1>

<p align="center">
<a href="../../README.md">English</a> &nbsp;
<a href="README.zh-CN.md">简体中文</a> &nbsp;
<a href="README.ja.md">日本語</a> &nbsp;
<a href="README.ko.md">한국어</a> &nbsp;
<a href="README.es.md">Español</a> &nbsp;
<a href="README.fr.md">Français</a> &nbsp;
<a href="README.de.md">Deutsch</a> &nbsp;
<a href="README.pt-BR.md">Português</a> &nbsp;
<a href="README.it.md">Italiano</a> &nbsp;
<a href="README.ru.md">Русский</a> &nbsp;
<a href="README.hi.md">हिन्दी</a> &nbsp;
<a href="README.ar.md">العربية</a> &nbsp;
<b>Türkçe</b> &nbsp;
<a href="README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
<a href="#do"><b>Neler yapar</b></a> &nbsp;
<a href="#try"><b>Dene</b></a> &nbsp;
<a href="#need"><b>Ne gerekir</b></a> &nbsp;
<a href="#works"><b>Neyle çalışır</b></a> &nbsp;
<a href="#privacy"><b>Gizlilik</b></a> &nbsp;
<a href="#questions"><b>Sorular</b></a>
</p>

Helios sohbetlerinizi, kod ajanlarınızı, notlarınızı, takviminizi, e-postanızı ve piyasaları Mac’inizde yaşayan tek bir Brain’de toplar. Mac uygulamasında, telefonda ya da terminalde açın, aynı konuşmaya kaldığınız yerden devam edin. **[İki dakikada deneyin](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="Küçük bir Mac’in durduğu masa. Monitörde ve telefonda Helios açık"></picture>

<p align="center"><sub>Masa görseli yapay zekâ ile üretildi. Ekranlardaki uygulama gerçektir ve örnek verilerle çalışır.</sub></p>

<a id="do"></a>

## Neleri devredebilirsiniz

| Siz söyleyin | Karşılığında |
| --- | --- |
| “Hangi e-postalar yanıt bekliyor?” | Yanıt bekleyen iki e-posta, gönderenleri ve önerebileceğiniz bir saat |
| “Uzun koşum için yer bul.” | Takviminizde önerilen bir saat ve gerekçesi. Siz onaylayınca eklenir |
| “Marcus’a doğum günü mesajı yaz.” | Marcus hakkındaki notlarınızdan yararlanan bir taslak. Gönderip göndermemek size kalır |
| “Başarısız testleri bu gece düzelt.” | Sabah inceleyeceğiniz bir rapor ve yama |
| “Bu ay ne kadar harcadım?” | Mac’inizdeki bir modelin yanıtı. Mali bilgileriniz bulut modeline gitmez |
| `/debate gpt+claude Bu planı incele.` | Modellerin tartıştığı tek bir yanıt ve kalan itirazlar |

İşte Helios ile bir salı günü. Her görsel, örnek verilerle çalışan gerçek uygulamadır ve GitHub’da kullandığınız açık ya da koyu temaya uyar.

> Esas sürüm İngilizce [README](../../README.md) belgesidir. Uygulama ve aşağıdaki belgeler şimdilik İngilizcedir.

<img src="assets/sun-0530.svg" width="100%" alt="05:30">

## Brifing sizden önce hazır

Ajanlardan biri olan Herald onu 5:30’da yazar: etkinlikleriniz, yanıt bekleyen e-postalar, aramayı düşündüğünüz kişiler ve diğer ajanların gece yaptıkları. İsterseniz Helios size okur.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/briefing.dark.webp"><img src="assets/briefing.light.webp" width="100%" alt="Sabah brifingi: günün çizgisi, dört etkinlik ve aranacak üç kişi"></picture>

<img src="assets/sun-0910.svg" width="100%" alt="09:10">

## Kodu devredin

Bir klasör açın, proje sohbeti Claude, Codex, yerel bir model ya da başka bir kod aracıyla o klasörün içinde çalışsın. Kontrol noktaları, Git incelemesi, terminal ve sıraya alınmış mesajlar hazırdır. Araç destekliyorsa, çalışırken yönünü değiştirebilirsiniz.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/chat.dark.webp"><img src="assets/chat.light.webp" width="100%" alt="Proje sohbeti: bir istek, yol açtığı kod değişikliği ve sıradaki adım"></picture>

### Ya da terminalde kalın

Herhangi bir klasörde `helios` komutunu çalıştırın, aynı Brain ile konuşursunuz. Bir dosyayı değiştirmeden veya komut çalıştırmadan önce sorar. Betiklerde kullanmak için `-p` ekleyin.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/terminal.dark.webp"><img src="assets/terminal.light.webp" width="100%" alt="Helios terminal istemcisi: bir dosyayı değiştirmeden ve testleri çalıştırmadan önce sorar, sonra neyin değiştiğini söyler"></picture>

```sh
helios
git diff | helios -p "review this"
```

<img src="assets/sun-0952.svg" width="100%" alt="09:52">

## Sizi neyin beklediğini sorun

Sıradaki etkinliğiniz sekiz dakika sonra ve iki iş sizi bekliyor, bu yüzden Command center önce bunları söyler. Ctrl’ye basılı tutup konuşun ya da yazın. İşler, takvim, piyasalar ve insanlar kürenin çevresindedir.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/ask.dark.webp"><img src="assets/ask.light.webp" width="100%" alt="Command center: tek tık bir kurulumu onaylar, ardından yazılan soruya iki e-postayla ilgili yanıt gelir"></picture>

### Bir kez evet demeniz yeter

Herald cumartesi günkü 19 mil için çiftçi pazarından önce yer buldu. Öneriyi açın, gerekçeyi okuyun ve onaylayın. O zamana kadar takviminizde hiçbir şey değişmez.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/calendar.dark.webp"><img src="assets/calendar.light.webp" width="100%" alt="Takvim: önerilen uzun koşu açılır, gerekçesi okunur ve onaylanır"></picture>

### İnsanları ihmal etmeyin

Marcus’un doğum günü cuma ve beş haftadır görüşmediniz. Tek tıkla, yarı maraton hazırlığını da bilen bir taslak elinizde.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/friend.dark.webp"><img src="assets/friend.light.webp" width="100%" alt="Genel bakış: tek tıkla bir arkadaşa doğum günü mesajı taslağı hazırlanır"></picture>

<img src="assets/sun-1330.svg" width="100%" alt="13:30">

## Modelleri tartıştırın

Sohbette `/debate` yazın ve iki ya da üç değerlendirici seçin. Her biri bir taslak yazar, diğerlerini okur ve en iyisini savunur. Helios bunları birleştirir ve çözülmeden kalan itirazları gösterir.

<img src="assets/debate.tr.svg" width="100%" alt="Üç model ayrı ayrı taslak yazar, en fazla üç tur birbirini eleştirir ve tek bir yanıta varır.">

```text
/debate gpt+claude+gemini Bugün öğleden sonraki kariyer fuarı için 30 saniyelik bir tanıtım yaz.
```

<img src="assets/sun-1800.svg" width="100%" alt="18:00">

## Yanınıza alın

Takvimde altı millik hafif bir koşu var. Gökyüzünün altındaki zaman çizgisini sürükleyip havaya bakın, sonra çıkın. Brain Mac’te kalır, telefonunuz ona kendi Tailscale ağınızdan geçiş anahtarıyla ulaşır.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/weather.dark.webp"><img src="assets/weather.light.webp" width="100%" alt="Hava durumu sayfası: zaman çizgisi sürüklendikçe güneş, ay, bulutlar ve sıcaklık değişir"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/phones.dark.webp"><img src="assets/phones.light.webp" width="100%" alt="Üç telefonda Helios: brifing, Command center ve bir ajanın odası"></picture>

<img src="assets/sun-2315.svg" width="100%" alt="23:15">

## Uyuyun, gece vardiyası ajanlarda

Her iş alanının bir binası, her katın bir ekibi var. Mavi, ajanın çalıştığını gösterir. Turuncu, sizi beklediğini gösterir. Gece için bir görev bırakın, sabah raporu okuyun. Bir yamaya bakmak kodunuzu asla değiştirmez.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/rooms.dark.webp"><img src="assets/rooms.light.webp" width="100%" alt="Helios HQ’nun içi: ajanlar üç katta masalar arasında yürür, biri onay bekler"></picture>

## Aynı uygulamada dahası

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-markets.dark.webp"><img src="assets/more-markets.light.webp" width="100%" alt="Canlı grafiklerle piyasalar"></picture><br>Canlı grafiklerle piyasalar</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-team.dark.webp"><img src="assets/more-team.light.webp" width="100%" alt="Ajanların işlerini paylaştığı kanallar"></picture><br>Ajanların işlerini paylaştığı kanallar</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-jobs.dark.webp"><img src="assets/more-jobs.light.webp" width="100%" alt="Çalışan ya da bekleyen tüm işler"></picture><br>Çalışan ya da bekleyen tüm işler</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-work.dark.webp"><img src="assets/more-work.light.webp" width="100%" alt="Başvurular ve son tarihler"></picture><br>Başvurular ve son tarihler</td></tr>
</table>

<a id="privacy"></a>

## Mac’inizden neyin çıktığını bilin

Helios her isteği çalıştırmadan önce bu kurallarla denetler.

<img src="assets/rules.tr.svg" width="100%" alt="Özel notlar yerel modellerde kalır, e-posta Mac’te özetlenir, göndermek geçiş anahtarı ister ve satın almalar reddedilir.">

- **Özel notlar sizde kalır.** Para, sağlık ve insanlar gibi yerel olarak işaretlenen notları yalnızca Mac’inizdeki modeller okur.
- **Onay sizindir.** Geçiş anahtarınız ya da Mac uygulamasında bir onay gerekir. Tek bir işlem için, bir kez geçerlidir ve 10 dakika sonra sona erer.
- **Para yalnızca okunur.** Satın almalar, transferler ve alım satımlar onay verseniz bile reddedilir.
- **Hiçbir şey dışarıya açık değildir.** Brain yalnızca `127.0.0.1` üzerinde çalışır. Mac uygulaması ve terminal, yalnızca sizin açabildiğiniz bir soket kullanır.
- **Gizli bilgiler `.env` içinde kalır.** Git bu dosyayı yok sayar. Kimlik bilgilerini izlenen dosyalara, kasaya, günlüklere ya da komut argümanlarına yazmayın.

## Parçalar nasıl birleşiyor

<img src="assets/flow.tr.svg" width="100%" alt="Telefon, Mac uygulaması ve terminal tek bir Brain’e bağlanır. Brain de modeller, kasa ve servislerle konuşur.">

| Klasör | Ne işe yarar |
| --- | --- |
| [`brain/`](../../brain) | Brain: sohbet, modeller, oturum açma, izinler, kasa, bağlayıcılar, işler ve ajan oturumları. Node 24 ve TypeScript, derleme adımı yok. |
| [`app/`](../../app) | Bilgisayar ve telefon arayüzü. Saf JavaScript ile yazılır, tek sayfada birleştirilir. |
| [`desktop/`](../../desktop) | macOS için Electron uygulaması. Menü çubuğu, yüzen küre ve proje terminali içerir. |
| [`cli/`](../../cli) | Ink ile yazılmış `helios` terminal istemcisi. |
| [`ops/`](../../ops) | Kendiniz çalıştırdığınız kurulum, yedekleme ve launchd betikleri. |

<a id="try"></a>

## İki dakikada göz atın

Bu komutlar uygulamayı örnek verilerle açar. Hesap, Brain ya da anahtar gerekmez. macOS, Node.js 24 ve Python 3 yeterlidir.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

Uygulama açılınca aramak için `⌘K` tuşlarına basın, şehri gezmek için **Agents** bölümünü açın ve görünümü **Settings** içinden değiştirin.

## Gerçekten çalıştırın

Brain’i başlatın, ardından ikinci bir terminalde Mac uygulamasını derleyip açın. Komutlar Homebrew’daki `node@24` sürümünü bekler.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

`helios` komutu için klonladığınız klasörde şunu çalıştırın. `~/.local/bin`, `PATH` içinde olmalıdır.

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

`HELIOS_VAULT` ayarlamadıysanız notlarınız `~/Helios/Vault` içinde durur. Bu klasör bir Git deposunun ya da bulutla eşitlenen bir klasörün içindeyse Brain başlamaz. Yerel modeller, ses ve bağlı servisler isteğe bağlıdır ve her birinin ayrı kurulumu vardır. Telefondan erişim, yedekler ve oturum açılışında başlatma için [`ops/README.md`](../../ops/README.md) belgesini izleyin.

<a id="need"></a>

## Yalnızca gerekeni ekleyin

Her şeyi bir anda kurmanız gerekmez. Aksi belirtilmedikçe her satır, altındakiler olmadan da çalışır.

| Eklediğiniz | Elde ettiğiniz |
| --- | --- |
| Hiçbir şey | Örnek verilerle uygulamanın tamamı |
| Oturum açılmış `claude` veya `codex` komutu | Sohbet, proje sohbetleri, `/debate` ve terminal istemcisi |
| `llama-server` ve bir yerel model | Özel notlar, sabah brifingi, e-posta özetleri ve çevrimdışı yanıtlar |
| Google oturumu | Takviminiz ve belgeleriniz. E-posta için yerel model de gerekir |
| Tailscale | Geçiş anahtarı ve bildirimlerle telefonunuzda Helios |
| Whisper ve Kokoro ya da Voicebox | Mac’inizde işlenen dikte ve sesli yanıtlar |

<a id="works"></a>

## Zaten kullandıklarınızla çalışır

| Alan | Birlikte çalışır |
| --- | --- |
| Sohbet | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp |
| Kod | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| Kod inceleme | GitHub, GitLab, Bitbucket |
| Günlük hayat | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| Sağlık | Apple Health, Strava, Garmin |
| Para ve projeler | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| Ses | Whisper, Kokoro, Voicebox |

Bağlı hizmetler salt okunurdur. Google Takvim ve Gmail hariç: Helios bunlara yalnızca siz bir şeyi düzenlediğinizde veya onayladığınızda yazar.

<a id="questions"></a>

## Sorular

<details>
<summary><b>Ücretli mi?</b></summary>

Helios’un kendi aboneliği yoktur. Mevcut Claude ve ChatGPT planlarınızı kendi komut satırı araçlarıyla, Mac’inizdeki modelleri ya da Groq, Gemini ve OpenRouter’ın ücretsiz kotalarını kullanır. Anthropic veya OpenAI API anahtarı asla istemez.

</details>

<details>
<summary><b>Nasıl bir Mac gerekir?</b></summary>

Bulut modelleri için macOS ve Node.js 24 çalıştıran bir Mac yeterlidir. Yerel model, boyutuna uygun bellek ister: varsayılan model 111 GB’lık bir indirmedir, uygulama içinden Hugging Face’ten daha küçük bir GGUF modeli seçebilirsiniz.

</details>

<details>
<summary><b>Plan sınırına ulaşınca ne olur?</b></summary>

**Auto** seçiliyse Helios yerel modele, yüklü yerel model yoksa ücretsiz bir sağlayıcıya geçer. Claude veya Codex’i kendiniz seçtiyseniz sınırın sıfırlanmasını bekler.

</details>

<details>
<summary><b>Çevrimdışı çalışır mı?</b></summary>

Evet, yüklü bir yerel modelle. Sohbet, notlar ve arama çalışmaya devam eder; hizmetler bağlantı gelince güncellenir.

</details>

<details>
<summary><b>Bir ajan sormadan dosyalarımı değiştirebilir mi?</b></summary>

Projeler, düzenleme ve komutlardan önce soran bir modda başlar; bunu her proje için değiştirebilirsiniz. `ops/grant-folder.sh` ile izin verdiğiniz bir klasörde Cursor, OpenCode, Hermes ve Antigravity sormadan çalışır.

</details>

<details>
<summary><b>Windows veya Linux’ta çalışır mı?</b></summary>

Hayır. Brain, macOS korumalı alanına dayanır. Yine de Helios’u Tailscale ağınızdaki başka bir cihazın tarayıcısında açabilirsiniz.

</details>

<details>
<summary><b>Brain başlamıyor. Neye bakmalıyım?</b></summary>

`node --version` çıktısının 24 olduğunu ve kasanızın bir Git deposunda ya da eşitlenen bir klasörde olmadığını kontrol edin. Nedeni terminalde yazar. Çalışıyorsa `curl -s 127.0.0.1:4100/api/health` yanıt verir.

</details>

## Değişikliklerinizi denetleyin

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

Hızlı denetim tipleri, uygulama derlemesini, Brain testlerini ve kısa bir tarayıcı testini kapsar. Tam denetim Rust araçlarını, CLI’yi, tarayıcıyı, Electron’u, operasyonu ve ses testlerini ekler. Testler geçici veri kullanır, kasanıza ya da gerçek bir hesaba dokunmaz. Katkıda bulunmadan önce [`AGENTS.md`](../../AGENTS.md) belgesini okuyun.

## Daha fazlası

- [`docs/guide.md`](../../docs/guide.md): Günlük kullanım: dosyalar, kuyruklar, kısayollar ve uzak Brain’ler
- [`docs/cli.md`](../../docs/cli.md): Terminal istemcisi ve izin kuralları
- [`docs/desktop-companion.md`](../../docs/desktop-companion.md): Yüzen küre, dikte ve ekran bağlamı
- [`desktop/README.md`](../../desktop/README.md): Mac uygulaması
- [`ops/README.md`](../../ops/README.md): Çalıştırma, yedekleme ve geri yükleme
- [`app/DESIGN.md`](../../app/DESIGN.md): Arayüzün görünümü ve davranışı
- [`app/DATA-CONTRACTS.md`](../../app/DATA-CONTRACTS.md): Uygulamanın Brain’den beklediği veriler
- [`AGENTS.md`](../../AGENTS.md): Geliştirme akışı ve güvenlik kuralları

Helios tek bir sahip için yapılmış kişisel bir projedir. Barındırılan bir servis değildir. macOS servislerine, klasör erişimine, kimlik bilgilerine ya da ağa dokunan adımları siz çalıştırırsınız.
