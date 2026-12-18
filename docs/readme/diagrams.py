"""Draws the README's animated SVGs in every language: python3 docs/readme/diagrams.py

flow, rules and debate carry text, so there is one of each per language. The sun tracks carry only a time, so every language shares them.
Each SVG paints GitHub's own page colour behind itself and follows the reader's light or dark setting."""
from html import escape
from math import cos, pi
from pathlib import Path

OUT = Path(__file__).parent / "assets"
W = 1200
RTL = {"ar"}
MARK = (Path(__file__).parents[2] / "app/brand/helios-mark.svg").read_text().split(">", 1)[1].rsplit("</svg>", 1)[0]
MARK = MARK.replace("var(--helios-mark-copper, #BB682F)", "#BB682F").replace('fill="var(--helios-mark-light, #F4EBDD)"', 'class="mk"')

# flow: alt, then (title, detail) for phone, Mac app, terminal, brain, local models, cloud models, vault, services
# rules: alt, then per row (what, detail, gate, result)
# debate: alt, drafts, rounds, answer
T = {
    "en": {
        "flow": ["The phone, Mac app and terminal connect to one brain, which talks to models, the vault and services.",
                 ("Phone", "passkey, over Tailscale"), ("Mac app", "private socket"), ("Terminal", "private socket"),
                 ("Brain", "on your Mac"), ("Local models", "private notes stay here"), ("Cloud models", "Claude, Codex and others"),
                 ("Vault", "plain Markdown files"), ("Services", "calendar, email, health")],
        "rules": ["Private notes stay on local models, email is summarized locally, sending asks for a passkey, and purchases are refused.",
                  ("Private note", "money, health, people", "Stays on the Mac", "Local model"),
                  ("Email, calendar", "before a cloud model", "Summarized locally", "Cloud gets the summary"),
                  ("Send a message", "approval lasts 10 minutes", "Asks for your passkey", "Sent once"),
                  ("Buy, pay, trade", "by any agent", "Always refused", "Never runs")],
        "debate": ["Three models draft separately, critique each other for up to three rounds and end with one answer.",
                   "Separate drafts", "Critique and vote, up to 3 rounds", "One answer"]},
    "zh-CN": {
        "flow": ["手机、Mac 应用和终端连接同一个 Brain，由它连接模型、知识库和各项服务。",
                 ("手机", "通行密钥，经 Tailscale"), ("Mac 应用", "私有套接字"), ("终端", "私有套接字"),
                 ("Brain", "在你的 Mac 上"), ("本地模型", "私密笔记只留在这里"), ("云端模型", "Claude、Codex 等"),
                 ("知识库", "纯 Markdown 文件"), ("服务", "日历、邮件、健康")],
        "rules": ["私密笔记只交给本地模型，邮件先在本地摘要，发送需要通行密钥，购买一律拒绝。",
                  ("私密笔记", "财务、健康、人际", "留在 Mac 上", "本地模型"),
                  ("邮件与日历", "交给云端模型之前", "先在本地摘要", "云端只收到摘要"),
                  ("发送消息", "批准 10 分钟内有效", "需要你的通行密钥", "只发送一次"),
                  ("购买、付款、交易", "任何智能体", "一律拒绝", "绝不执行")],
        "debate": ["三个模型各自起草，互相批评最多三轮，最后得出一个答案。", "各自起草", "互评并投票，最多 3 轮", "一个答案"]},
    "ja": {
        "flow": ["スマートフォン、Mac アプリ、ターミナルが 1 つの Brain につながり、Brain がモデル、Vault、各サービスとやり取りします。",
                 ("スマートフォン", "パスキー、Tailscale 経由"), ("Mac アプリ", "専用ソケット"), ("ターミナル", "専用ソケット"),
                 ("Brain", "あなたの Mac 上"), ("ローカルモデル", "非公開ノートはここだけ"), ("クラウドモデル", "Claude、Codex など"),
                 ("Vault", "普通の Markdown"), ("サービス", "予定、メール、健康")],
        "rules": ["非公開ノートはローカルモデルだけが扱い、メールは手元で要約し、送信にはパスキーが必要で、購入は常に拒否します。",
                  ("非公開ノート", "お金、健康、人間関係", "Mac の外に出ない", "ローカルモデル"),
                  ("メールと予定", "クラウドに渡す前", "手元で要約", "クラウドには要約だけ"),
                  ("メッセージ送信", "承認は 10 分間有効", "パスキーを確認", "1 回だけ送信"),
                  ("購入、支払い、取引", "どのエージェントでも", "常に拒否", "実行されない")],
        "debate": ["3 つのモデルが別々に下書きし、最大 3 ラウンド批評し合って、1 つの答えにまとめます。", "別々に下書き", "批評と投票、最大 3 ラウンド", "1 つの答え"]},
    "ko": {
        "flow": ["휴대폰, Mac 앱, 터미널이 하나의 Brain에 연결되고, Brain이 모델과 볼트, 서비스와 통신합니다.",
                 ("휴대폰", "패스키, Tailscale 경유"), ("Mac 앱", "비공개 소켓"), ("터미널", "비공개 소켓"),
                 ("Brain", "내 Mac에서 실행"), ("로컬 모델", "비공개 노트는 여기에만"), ("클라우드 모델", "Claude, Codex 등"),
                 ("볼트", "일반 Markdown 파일"), ("서비스", "캘린더, 이메일, 건강")],
        "rules": ["비공개 노트는 로컬 모델만 다루고, 이메일은 로컬에서 요약하며, 전송에는 패스키가 필요하고, 구매는 항상 거부합니다.",
                  ("비공개 노트", "돈, 건강, 사람", "Mac 안에만 보관", "로컬 모델"),
                  ("이메일과 캘린더", "클라우드 모델에 앞서", "로컬에서 요약", "클라우드에는 요약만"),
                  ("메시지 보내기", "승인은 10분간 유효", "패스키 확인", "한 번만 전송"),
                  ("구매, 결제, 거래", "모든 에이전트", "항상 거부", "실행되지 않음")],
        "debate": ["세 모델이 따로 초안을 쓰고, 최대 세 라운드 동안 서로 비평한 뒤 하나의 답을 냅니다.", "각자 초안 작성", "비평과 투표, 최대 3라운드", "하나의 답"]},
    "es": {
        "flow": ["El teléfono, la app de Mac y la terminal se conectan a un solo Brain, que habla con los modelos, la bóveda y los servicios.",
                 ("Teléfono", "passkey, por Tailscale"), ("App de Mac", "socket privado"), ("Terminal", "socket privado"),
                 ("Brain", "en tu Mac"), ("Modelos locales", "las notas privadas no salen"), ("Modelos en la nube", "Claude, Codex y otros"),
                 ("Bóveda", "archivos Markdown"), ("Servicios", "calendario, correo, salud")],
        "rules": ["Las notas privadas se quedan en modelos locales, el correo se resume en el Mac, enviar pide tu passkey y las compras se rechazan.",
                  ("Nota privada", "dinero, salud, personas", "Se queda en el Mac", "Modelo local"),
                  ("Correo, calendario", "antes de ir a la nube", "Se resume en el Mac", "La nube ve el resumen"),
                  ("Enviar un mensaje", "el permiso dura 10 minutos", "Pide tu passkey", "Se envía una vez"),
                  ("Comprar, pagar, operar", "cualquier agente", "Siempre rechazado", "Nunca se ejecuta")],
        "debate": ["Tres modelos escriben por separado, se critican hasta tres rondas y terminan con una sola respuesta.", "Borradores separados", "Crítica y voto, hasta 3 rondas", "Una respuesta"]},
    "fr": {
        "flow": ["Le téléphone, l’app Mac et le terminal se connectent à un seul Brain, qui parle aux modèles, au coffre et aux services.",
                 ("Téléphone", "passkey, via Tailscale"), ("App Mac", "socket privé"), ("Terminal", "socket privé"),
                 ("Brain", "sur votre Mac"), ("Modèles locaux", "les notes privées y restent"), ("Modèles cloud", "Claude, Codex et d’autres"),
                 ("Coffre", "fichiers Markdown"), ("Services", "agenda, e-mail, santé")],
        "rules": ["Les notes privées restent sur les modèles locaux, l’e-mail est résumé sur le Mac, l’envoi demande votre passkey et les achats sont refusés.",
                  ("Note privée", "argent, santé, proches", "Reste sur le Mac", "Modèle local"),
                  ("E-mail, agenda", "avant un modèle cloud", "Résumé sur le Mac", "Le cloud lit le résumé"),
                  ("Envoyer un message", "accord valable 10 minutes", "Demande votre passkey", "Envoyé une fois"),
                  ("Acheter, payer, trader", "quel que soit l’agent", "Toujours refusé", "Jamais exécuté")],
        "debate": ["Trois modèles écrivent séparément, se critiquent pendant trois tours au plus et aboutissent à une seule réponse.", "Brouillons séparés", "Critique et vote, 3 tours au plus", "Une réponse"]},
    "de": {
        "flow": ["Telefon, Mac-App und Terminal verbinden sich mit einem Brain, das mit Modellen, Vault und Diensten spricht.",
                 ("Telefon", "Passkey, über Tailscale"), ("Mac-App", "privater Socket"), ("Terminal", "privater Socket"),
                 ("Brain", "auf deinem Mac"), ("Lokale Modelle", "Privates bleibt hier"), ("Cloud-Modelle", "Claude, Codex und andere"),
                 ("Vault", "einfache Markdown-Dateien"), ("Dienste", "Kalender, E-Mail, Gesundheit")],
        "rules": ["Private Notizen bleiben bei lokalen Modellen, E-Mails werden lokal zusammengefasst, Senden braucht deinen Passkey, Käufe werden abgelehnt.",
                  ("Private Notiz", "Geld, Gesundheit, Menschen", "Bleibt auf dem Mac", "Lokales Modell"),
                  ("E-Mail, Kalender", "vor einem Cloud-Modell", "Lokal zusammengefasst", "Cloud sieht nur das"),
                  ("Nachricht senden", "Freigabe gilt 10 Minuten", "Fragt nach dem Passkey", "Einmal gesendet"),
                  ("Kaufen, zahlen, handeln", "durch jeden Agenten", "Immer abgelehnt", "Läuft nie")],
        "debate": ["Drei Modelle schreiben getrennt, kritisieren sich bis zu drei Runden lang und enden mit einer Antwort.", "Getrennte Entwürfe", "Kritik und Abstimmung, bis zu 3 Runden", "Eine Antwort"]},
    "pt-BR": {
        "flow": ["O celular, o app para Mac e o terminal se conectam a um só Brain, que fala com os modelos, o cofre e os serviços.",
                 ("Celular", "passkey, via Tailscale"), ("App para Mac", "socket privado"), ("Terminal", "socket privado"),
                 ("Brain", "no seu Mac"), ("Modelos locais", "notas privadas ficam aqui"), ("Modelos na nuvem", "Claude, Codex e outros"),
                 ("Cofre", "arquivos Markdown"), ("Serviços", "agenda, e-mail, saúde")],
        "rules": ["Notas privadas ficam nos modelos locais, o e-mail é resumido no Mac, enviar pede sua passkey e compras são recusadas.",
                  ("Nota privada", "dinheiro, saúde, pessoas", "Fica no Mac", "Modelo local"),
                  ("E-mail, agenda", "antes de ir para a nuvem", "Resumido no Mac", "A nuvem vê o resumo"),
                  ("Enviar mensagem", "a aprovação dura 10 minutos", "Pede sua passkey", "Enviada uma vez"),
                  ("Comprar, pagar, operar", "qualquer agente", "Sempre recusado", "Nunca é executado")],
        "debate": ["Três modelos escrevem separadamente, criticam uns aos outros por até três rodadas e chegam a uma resposta.", "Rascunhos separados", "Crítica e voto, até 3 rodadas", "Uma resposta"]},
    "it": {
        "flow": ["Telefono, app per Mac e terminale si collegano a un solo Brain, che parla con i modelli, il vault e i servizi.",
                 ("Telefono", "passkey, via Tailscale"), ("App per Mac", "socket privato"), ("Terminale", "socket privato"),
                 ("Brain", "sul tuo Mac"), ("Modelli locali", "le note private restano qui"), ("Modelli cloud", "Claude, Codex e altri"),
                 ("Vault", "semplici file Markdown"), ("Servizi", "calendario, email, salute")],
        "rules": ["Le note private restano ai modelli locali, le email vengono riassunte sul Mac, l’invio chiede la passkey e gli acquisti sono rifiutati.",
                  ("Nota privata", "soldi, salute, persone", "Resta sul Mac", "Modello locale"),
                  ("Email, calendario", "prima di un modello cloud", "Riassunti sul Mac", "Il cloud vede il riassunto"),
                  ("Inviare un messaggio", "il consenso dura 10 minuti", "Chiede la tua passkey", "Inviato una volta"),
                  ("Comprare, pagare", "e fare trading, per ogni agente", "Sempre rifiutato", "Mai eseguito")],
        "debate": ["Tre modelli scrivono separatamente, si criticano per un massimo di tre turni e arrivano a una sola risposta.", "Bozze separate", "Critica e voto, fino a 3 turni", "Una risposta"]},
    "ru": {
        "flow": ["Телефон, приложение для Mac и терминал подключаются к одному Brain, а он работает с моделями, хранилищем и сервисами.",
                 ("Телефон", "passkey, через Tailscale"), ("Приложение Mac", "закрытый сокет"), ("Терминал", "закрытый сокет"),
                 ("Brain", "на вашем Mac"), ("Локальные модели", "личное остаётся здесь"), ("Облачные модели", "Claude, Codex и другие"),
                 ("Хранилище", "обычные файлы Markdown"), ("Сервисы", "календарь, почта, здоровье")],
        "rules": ["Личные заметки читают только локальные модели, почта кратко пересказывается на Mac, отправка требует passkey, покупки отклоняются.",
                  ("Личная заметка", "деньги, здоровье, люди", "Остаётся на Mac", "Локальная модель"),
                  ("Почта, календарь", "перед облачной моделью", "Пересказ на Mac", "В облако идёт пересказ"),
                  ("Отправить сообщение", "разрешение на 10 минут", "Нужен ваш passkey", "Отправка один раз"),
                  ("Купить, оплатить", "и торговать, любому агенту", "Всегда отказ", "Не выполняется")],
        "debate": ["Три модели пишут черновики отдельно, критикуют друг друга до трёх раундов и приходят к одному ответу.", "Отдельные черновики", "Критика и голосование, до 3 раундов", "Один ответ"]},
    "hi": {
        "flow": ["फ़ोन, Mac ऐप और टर्मिनल एक ही Brain से जुड़ते हैं, जो मॉडल, वॉल्ट और सेवाओं से बात करता है।",
                 ("फ़ोन", "पासकी, Tailscale से"), ("Mac ऐप", "निजी सॉकेट"), ("टर्मिनल", "निजी सॉकेट"),
                 ("Brain", "आपके Mac पर"), ("लोकल मॉडल", "निजी नोट यहीं रहते हैं"), ("क्लाउड मॉडल", "Claude, Codex और अन्य"),
                 ("वॉल्ट", "सादी Markdown फ़ाइलें"), ("सेवाएँ", "कैलेंडर, ईमेल, सेहत")],
        "rules": ["निजी नोट लोकल मॉडल तक रहते हैं, ईमेल का सार Mac पर बनता है, भेजने के लिए पासकी चाहिए और ख़रीदारी हमेशा रोकी जाती है।",
                  ("निजी नोट", "पैसा, सेहत, लोग", "Mac पर ही रहता है", "लोकल मॉडल"),
                  ("ईमेल, कैलेंडर", "क्लाउड मॉडल से पहले", "सार Mac पर बनता है", "क्लाउड को सिर्फ़ सार"),
                  ("संदेश भेजना", "मंज़ूरी 10 मिनट चलती है", "आपकी पासकी माँगता है", "एक बार भेजा जाता है"),
                  ("ख़रीदना, भुगतान, ट्रेड", "कोई भी एजेंट", "हमेशा मना", "कभी नहीं चलता")],
        "debate": ["तीन मॉडल अलग-अलग मसौदे लिखते हैं, तीन दौर तक एक-दूसरे की आलोचना करते हैं और एक जवाब पर पहुँचते हैं।", "अलग-अलग मसौदे", "आलोचना और वोट, 3 दौर तक", "एक जवाब"]},
    "ar": {
        "flow": ["يتصل الهاتف وتطبيق Mac والطرفية بـ Brain واحد يتعامل مع النماذج والخزنة والخدمات.",
                 ("الهاتف", "مفتاح مرور عبر Tailscale"), ("تطبيق Mac", "مقبس خاص"), ("الطرفية", "مقبس خاص"),
                 ("Brain", "على جهاز Mac"), ("النماذج المحلية", "الملاحظات الخاصة تبقى هنا"), ("النماذج السحابية", "Claude وCodex وغيرهما"),
                 ("الخزنة", "ملفات Markdown عادية"), ("الخدمات", "التقويم والبريد والصحة")],
        "rules": ["تبقى الملاحظات الخاصة لدى النماذج المحلية، ويُلخَّص البريد على الجهاز، ويتطلب الإرسال مفتاح المرور، وتُرفض المشتريات دائمًا.",
                  ("ملاحظة خاصة", "المال والصحة والأشخاص", "تبقى على Mac", "نموذج محلي"),
                  ("البريد والتقويم", "قبل أي نموذج سحابي", "يُلخَّص على الجهاز", "السحابة ترى الملخص"),
                  ("إرسال رسالة", "الموافقة صالحة 10 دقائق", "يطلب مفتاح المرور", "تُرسل مرة واحدة"),
                  ("شراء ودفع وتداول", "من أي وكيل", "مرفوض دائمًا", "لا يُنفَّذ أبدًا")],
        "debate": ["تكتب ثلاثة نماذج مسوداتها منفصلة، وينقد بعضها بعضًا حتى ثلاث جولات، ثم تصل إلى إجابة واحدة.", "مسودات منفصلة", "نقد وتصويت، حتى 3 جولات", "إجابة واحدة"]},
    "tr": {
        "flow": ["Telefon, Mac uygulaması ve terminal tek bir Brain’e bağlanır. Brain de modeller, kasa ve servislerle konuşur.",
                 ("Telefon", "geçiş anahtarı, Tailscale"), ("Mac uygulaması", "özel soket"), ("Terminal", "özel soket"),
                 ("Brain", "Mac’inizde"), ("Yerel modeller", "özel notlar burada kalır"), ("Bulut modelleri", "Claude, Codex ve diğerleri"),
                 ("Kasa", "düz Markdown dosyaları"), ("Servisler", "takvim, e-posta, sağlık")],
        "rules": ["Özel notlar yerel modellerde kalır, e-posta Mac’te özetlenir, göndermek geçiş anahtarı ister ve satın almalar reddedilir.",
                  ("Özel not", "para, sağlık, insanlar", "Mac’te kalır", "Yerel model"),
                  ("E-posta, takvim", "bulut modelinden önce", "Mac’te özetlenir", "Bulut özeti görür"),
                  ("Mesaj gönderme", "onay 10 dakika geçerli", "Geçiş anahtarı ister", "Bir kez gönderilir"),
                  ("Satın alma, ödeme", "ve alım satım, her ajan için", "Her zaman reddedilir", "Asla çalışmaz")],
        "debate": ["Üç model ayrı ayrı taslak yazar, en fazla üç tur birbirini eleştirir ve tek bir yanıta varır.", "Ayrı taslaklar", "Eleştiri ve oylama, en fazla 3 tur", "Tek yanıt"]},
    "vi": {
        "flow": ["Điện thoại, ứng dụng Mac và terminal kết nối với một Brain, nơi làm việc với các mô hình, kho ghi chú và dịch vụ.",
                 ("Điện thoại", "passkey, qua Tailscale"), ("Ứng dụng Mac", "socket riêng"), ("Terminal", "socket riêng"),
                 ("Brain", "trên máy Mac của bạn"), ("Mô hình cục bộ", "ghi chú riêng ở lại đây"), ("Mô hình đám mây", "Claude, Codex và khác"),
                 ("Kho ghi chú", "tệp Markdown thuần"), ("Dịch vụ", "lịch, email, sức khỏe")],
        "rules": ["Ghi chú riêng chỉ dùng mô hình cục bộ, email được tóm tắt trên Mac, gửi tin cần passkey và mọi giao dịch mua đều bị từ chối.",
                  ("Ghi chú riêng", "tiền bạc, sức khỏe, người thân", "Ở lại trên Mac", "Mô hình cục bộ"),
                  ("Email, lịch", "trước mô hình đám mây", "Tóm tắt trên Mac", "Đám mây chỉ thấy tóm tắt"),
                  ("Gửi tin nhắn", "chấp thuận có hạn 10 phút", "Hỏi passkey của bạn", "Chỉ gửi một lần"),
                  ("Mua, trả tiền, giao dịch", "với mọi tác nhân", "Luôn bị từ chối", "Không bao giờ chạy")],
        "debate": ["Ba mô hình viết nháp riêng, phản biện nhau tối đa ba vòng rồi đi đến một câu trả lời.", "Bản nháp riêng", "Phản biện và bỏ phiếu, tối đa 3 vòng", "Một câu trả lời"]},
}

# One Tuesday in the app's sample data. Each track starts where the one before it stopped.
DAY = [("0530", 5.5), ("0910", 9 + 10 / 60), ("0952", 9 + 52 / 60), ("1330", 13.5), ("1800", 18.0), ("2315", 23.25)]


def svg(name, lang, h, alt, shapes, words):
    """shapes mirror for right-to-left languages; words are placed by x() and stay readable."""
    rtl = lang in RTL
    if rtl:
        shapes = f'<g transform="translate({W} 0) scale(-1 1)">{shapes}</g>'
    (OUT / name).write_text(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {h}" lang="{lang}" role="img" aria-label="{escape(alt)}">
<style>
:root{{--page:#fff;--card:#EEF2F7;--line:#C4D0E0;--ink:#0E1624;--ink2:#3C495C;--arc:#2F71E4;--arch:#1F56B8;--ember:#D96C0F;--go:#15805A;--stop:#C93434;--mk:#0E1624}}
@media (prefers-color-scheme:dark){{:root{{--page:#0D1117;--card:#161C27;--line:#2E3849;--ink:#EEF2F7;--ink2:#A7B2C5;--arc:#2F71E4;--arch:#74A8FF;--ember:#F08A2E;--go:#4BC08E;--stop:#E85A5A;--mk:#F4EBDD}}}}
text{{font-family:Barlow,-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans","PingFang SC","Hiragino Sans","Apple SD Gothic Neo","Microsoft YaHei","Yu Gothic","Malgun Gothic","Kohinoor Devanagari","Nirmala UI","Geeza Pro",sans-serif;fill:var(--ink);direction:{"rtl" if rtl else "ltr"}}}
.t{{font-size:24px;font-weight:600}}.d{{font-size:17px;fill:var(--ink2)}}.m{{text-anchor:middle}}.num{{font-size:64px;font-weight:600;font-variant-numeric:tabular-nums;direction:ltr}}
.mk{{fill:var(--mk)}}.w{{fill:none;stroke:var(--line);stroke-width:2}}.fp{{fill:var(--page)}}.fc{{fill:var(--card)}}
.arc{{fill:var(--arc)}}.arch{{fill:var(--arch)}}.ember{{fill:var(--ember)}}.go{{fill:var(--go)}}.stop{{fill:var(--stop)}}
.spin{{animation:s 40s linear infinite;transform-box:fill-box;transform-origin:center}}@keyframes s{{to{{transform:rotate(360deg)}}}}
@media (prefers-reduced-motion:reduce){{.move{{display:none}}.spin{{animation:none}}}}
</style>
<rect class="fp" width="{W}" height="{h}" rx="20"/>
{shapes}
{words}
</svg>
''', encoding="utf-8")


def word(lang, x, y, s, cls, style=""):
    return f'<text class="{cls}" x="{W - x if lang in RTL else x}" y="{y}"{f" style={chr(34)}{style}{chr(34)}" if style else ""}>{escape(s)}</text>'


def dot(path, cls, dur, begin, r=5):
    """A light that fades in, rides the path and fades out."""
    return (f'<circle class="move {cls}" r="{r}" opacity="0"><animateMotion path="{path}" dur="{dur}s" begin="{begin}s" repeatCount="indefinite"/>'
            f'<animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.12;.88;1" dur="{dur}s" begin="{begin}s" repeatCount="indefinite"/></circle>')


def flow(lang, t):
    alt, *n = t
    cx, cy, w = 600, 248, 310
    left, right = [(6, y) for y in (46, 204, 362)], [(884, y) for y in (10, 138, 266, 394)]
    wires, dots, cards, words = "", "", "", ""

    def card(x, y, pair, cls):
        nonlocal cards, words
        cards += f'<rect class="fc" x="{x}" y="{y}" width="{w}" height="88" rx="14"/><circle class="{cls}" cx="{x + 24}" cy="{y + 32}" r="5"/>'
        words += word(lang, x + 42, y + 40, pair[0], "t") + word(lang, x + 42, y + 67, pair[1], "d")

    for i, (x, y) in enumerate(left):
        p = f"M{x + w} {y + 44}C{x + w + 90} {y + 44} {cx - 200} {cy} {cx - 112} {cy}"
        wires += f'<path class="w" d="{p}"/>'
        dots += dot(p, "arch", 2.6, i * .9)
        card(x, y, n[i], "arch")
    for i, (x, y) in enumerate(right):
        c = ("go", "arch", "ember", "arch")[i]
        p = f"M{cx + 112} {cy}C{cx + 200} {cy} {x - 90} {y + 44} {x} {y + 44}"
        back = f"M{x} {y + 44}C{x - 90} {y + 44} {cx + 200} {cy} {cx + 112} {cy}"
        wires += f'<path class="w" d="{p}"/>'
        dots += dot(p, c, 2.8, .6 + i * .7) + dot(back, c, 2.8, 2 + i * .7, 3.5)
        card(x, y, n[4 + i], c)
    brain = (f'<circle class="fp" cx="{cx}" cy="{cy}" r="112"/><circle class="spin" cx="{cx}" cy="{cy}" r="104" fill="none" style="stroke:var(--arc)" stroke-width="10" stroke-dasharray="2 8.89"/>'
             f'<circle class="fc" cx="{cx}" cy="{cy}" r="88"/>')
    words += (f'<g transform="translate({cx - 34} {cy - 66}) scale(.266)">{MARK}</g>' + word(lang, cx, cy + 32, n[3][0], "t m")
              + word(lang, cx, cy + 56, n[3][1], "d m", "font-size:15px"))
    svg(f"flow.{lang}.svg", lang, 492, alt, wires + dots + brain + cards, words)


def rules(lang, t):
    alt, *rows = t
    shapes = words = ""
    for i, (what, detail, gate, result) in enumerate(rows):
        y, c, blocked, stop = 40 + i * 112, ("go", "arch", "ember", "stop")[i], i == 3, 570
        end = stop - 12 if blocked else 846
        shapes += (f'<path class="w" d="M350 {y}H{stop}"/><path class="w" d="M{stop} {y}H860"{" stroke-dasharray=" + chr(34) + "2 10" + chr(34) if blocked else ""}/>'
                   f'<rect class="{c}" x="{stop - 4}" y="{y - 22}" width="8" height="44" rx="4"/>'
                   + (f'<circle cx="866" cy="{y}" r="6" fill="none" style="stroke:var(--stop)" stroke-width="2"/>' if blocked else f'<circle class="{c}" cx="866" cy="{y}" r="7"/>'))
        words += (word(lang, 6, y - 2, what, "t") + word(lang, 6, y + 25, detail, "d") + word(lang, stop, y + 48, gate, "d m", "fill:var(--ink)")
                  + word(lang, 890, y + 8, result, "t", "font-size:21px" + (";fill:var(--ink2)" if blocked else "")))
        # ride to the gate, wait there, then pass it or (for money) turn back
        pts, times = ((f"350;{end - 6};{end - 34};{end - 34};{end - 34}", "0;.35;.45;.9;1") if blocked
                      else (f"350;{stop - 20};{stop - 20};{end};{end}", "0;.35;.55;.9;1"))
        tm = f'dur="4.8s" begin="{i * .5}s" repeatCount="indefinite"'
        shapes += (f'<rect class="move {c}" x="350" y="{y - 8}" width="16" height="16" rx="4" opacity="0">'
                   f'<animate attributeName="x" values="{pts}" keyTimes="{times}" calcMode="spline" keySplines=".4 0 .2 1;0 0 1 1;.4 0 .2 1;0 0 1 1" {tm}/>'
                   f'<animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;.06;.84;.92;1" {tm}/></rect>')
    svg(f"rules.{lang}.svg", lang, 440, alt, shapes, words)


def debate(lang, t):
    alt, drafts, rounds, answer = t
    lanes, cols, end = [(60, "arch", "gpt"), (150, "ember", "claude"), (240, "go", "gemini")], (410, 600, 790), 1010
    shapes = words = ""
    for x in cols:
        shapes += f'<path class="w" d="M{x} 40V260" stroke-dasharray="2 8"/>'
    for i, (y, c, name) in enumerate(lanes):
        p = f"M150 {y}H790C890 {y} 900 150 {end - 34} 150"
        shapes += f'<path class="w" d="{p}"/>' + dot(p, c, 5.6, i * .25, 7)
        words += word("en", W - 130 if lang in RTL else 130, y + 8, name, "t", "direction:ltr;text-anchor:" + ("start" if lang in RTL else "end"))
        for k, x in enumerate(cols):
            shapes += f'<circle class="{c}" cx="{x}" cy="{y}" r="8"/>'
            # at each round every draft goes to the other two
            for y2, c2, _ in lanes:
                if y2 != y:
                    shapes += dot(f"M{x} {y}L{x} {y2}", c, 1.1, 1.3 + k * 1.1 + i * .2, 4)
    shapes += f'<circle class="fc" cx="{end}" cy="150" r="34"/><circle cx="{end}" cy="150" r="33" fill="none" style="stroke:var(--arc)" stroke-width="3"/>'
    words += f'<g transform="translate({(W - end if lang in RTL else end) - 20} 130) scale(.156)">{MARK}</g>'
    words += word(lang, 6, 312, drafts, "d") + word(lang, 600, 312, rounds, "d m") + word(lang, end, 312, answer, "d m")
    svg(f"debate.{lang}.svg", lang, 326, alt, shapes, words)


def sun(i):
    name, now = DAY[i]
    before = DAY[i - 1][1] if i else 4.0
    x = lambda h: 210 + h / 24 * 980
    y = lambda h: 66 + 44 * cos((h - 12.6) / 24 * 2 * pi) * -1
    path = lambda a, b: "M" + "L".join(f"{x(a + (b - a) * k / 60):.1f} {y(a + (b - a) * k / 60):.1f}" for k in range(61))
    tick = "".join(f'<path class="w" d="M{x(h):.1f} 63V69"/>' for h in range(0, 25, 3))
    ride = path(before, now)
    s = (f'<path class="w" d="M210 66H1190"/>{tick}<path class="w" d="{path(0, 24)}" stroke-dasharray="1 7" stroke-linecap="round"/>'
         f'<path d="{path(0, now)}" fill="none" style="stroke:var(--ember)" stroke-width="3" stroke-linecap="round"/>'
         + "".join(f'<circle class="fp" cx="{x(h):.1f}" cy="{y(h):.1f}" r="5" style="stroke:var(--ember)" stroke-width="2"/>' for _, h in DAY[:i])
         # rolls in from the last stop, then rests on this one
         + f'<circle class="ember" r="13"><animateMotion path="{ride}" dur="7s" keyPoints="0;1;1" keyTimes="0;.22;1" calcMode="spline" keySplines=".5 0 .2 1;0 0 1 1" repeatCount="indefinite"/></circle>')
    clock = f"{name[:2]}:{name[2:]}"
    svg(f"sun-{name}.svg", "en", 128, clock, s, f'<text class="num" x="2" y="88">{clock}</text>')


if __name__ == "__main__":
    for old in OUT.glob("*.svg"):
        old.unlink()
    for lang, t in T.items():
        flow(lang, t["flow"])
        rules(lang, t["rules"])
        debate(lang, t["debate"])
    for i in range(len(DAY)):
        sun(i)
