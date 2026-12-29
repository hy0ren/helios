<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.light.webp"><img src="assets/hero.webp" width="100%" alt="Thành phố Helios trong 24 giờ: mặt trời đi quanh chiếc đồng hồ trên mặt bàn, ánh sáng quét qua các tòa nhà rồi đêm xuống"></picture>

<h1 align="center">Trung tâm AI của riêng bạn, ngay trên máy Mac của bạn</h1>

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
<a href="README.tr.md">Türkçe</a> &nbsp;
<b>Tiếng Việt</b>
</p>

<p align="center">
<a href="#do"><b>Làm được gì</b></a> &nbsp;
<a href="#try"><b>Dùng thử</b></a> &nbsp;
<a href="#need"><b>Cần những gì</b></a> &nbsp;
<a href="#works"><b>Hoạt động với</b></a> &nbsp;
<a href="#privacy"><b>Quyền riêng tư</b></a> &nbsp;
<a href="#questions"><b>Câu hỏi</b></a>
</p>

Helios gom trò chuyện, tác nhân lập trình, ghi chú, lịch, email và thị trường vào một Brain duy nhất nằm trên máy Mac của bạn. Mở bằng ứng dụng Mac, điện thoại hay terminal, bạn đều tiếp tục cùng một cuộc trò chuyện. **[Thử trong hai phút](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="Bàn làm việc với một chiếc Mac nhỏ, Helios hiện trên màn hình và điện thoại"></picture>

<p align="center"><sub>Khung cảnh bàn làm việc do AI tạo ra. Ứng dụng trên màn hình là thật, chạy với dữ liệu mẫu.</sub></p>

<a id="do"></a>

## Những việc bạn có thể giao

| Bạn nói | Bạn nhận được |
| --- | --- |
| “Email nào cần trả lời?” | Hai email cần trả lời, người gửi và một khung giờ để đề xuất |
| “Tìm chỗ cho buổi chạy dài của tôi.” | Một khung giờ đề xuất trên lịch kèm lý do. Chỉ được thêm khi bạn chấp thuận |
| “Viết tin nhắn sinh nhật cho Marcus.” | Bản nháp dựa trên ghi chú của bạn về Marcus. Gửi hay không là do bạn |
| “Tối nay sửa các bài test đang lỗi.” | Báo cáo và bản vá để bạn xem vào buổi sáng |
| “Tháng này tôi đã tiêu bao nhiêu?” | Câu trả lời từ mô hình trên máy Mac của bạn. Thông tin tài chính không đến mô hình đám mây |
| `/debate gpt+claude Xem lại kế hoạch này.` | Một câu trả lời đã được các mô hình tranh luận, kèm những phản đối còn lại |

Đây là một ngày thứ Ba với Helios. Mọi hình ảnh đều là ứng dụng thật chạy trên dữ liệu mẫu, theo giao diện sáng hoặc tối bạn đang dùng trên GitHub.

> Bản gốc là [README](../../README.md) tiếng Anh. Ứng dụng và các tài liệu bên dưới hiện chỉ có tiếng Anh.

<img src="assets/sun-0530.svg" width="100%" alt="05:30">

## Bản tin sáng xong trước khi bạn dậy

Herald, một trong các tác nhân, viết lúc 5:30: lịch của bạn, email cần trả lời, những người bạn định gọi và việc các tác nhân khác đã làm trong đêm. Bạn có thể nhờ Helios đọc cho nghe.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/briefing.dark.webp"><img src="assets/briefing.light.webp" width="100%" alt="Bản tin sáng: dòng thời gian trong ngày, bốn sự kiện và ba người cần liên lạc"></picture>

<img src="assets/sun-0910.svg" width="100%" alt="09:10">

## Giao phần mã cho Helios

Mở một thư mục và cuộc trò chuyện dự án sẽ làm việc ngay trong đó với Claude, Codex, mô hình cục bộ hoặc công cụ lập trình khác. Bạn có điểm khôi phục, xem xét Git, terminal và hàng đợi tin nhắn. Nếu công cụ hỗ trợ, bạn có thể đổi hướng khi nó đang chạy.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/chat.dark.webp"><img src="assets/chat.light.webp" width="100%" alt="Trò chuyện dự án: một yêu cầu, thay đổi mã và bước tiếp theo"></picture>

### Hoặc ở lại trong terminal

Chạy `helios` trong bất kỳ thư mục nào là bạn kết nối với cùng một Brain. Nó hỏi trước khi sửa tệp hoặc chạy lệnh. Thêm `-p` để dùng trong script.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/terminal.dark.webp"><img src="assets/terminal.light.webp" width="100%" alt="Ứng dụng terminal của Helios: hỏi trước khi sửa tệp và chạy test, rồi cho biết đã thay đổi gì"></picture>

```sh
helios
git diff | helios -p "review this"
```

<img src="assets/sun-0952.svg" width="100%" alt="09:52">

## Hỏi xem việc gì đang cần bạn

Sự kiện tiếp theo còn tám phút và có hai việc đang chờ bạn, nên Command center nói điều đó trước. Giữ Ctrl để nói, hoặc gõ. Tác vụ, lịch, thị trường và mọi người nằm quanh quả cầu.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/ask.dark.webp"><img src="assets/ask.light.webp" width="100%" alt="Command center: một cú nhấp chấp thuận việc cài đặt, rồi một câu hỏi được trả lời về hai email"></picture>

### Chỉ cần đồng ý một lần

Herald đã tìm được chỗ cho buổi chạy 19 dặm hôm thứ Bảy, trước giờ đi chợ nông sản. Mở đề xuất, đọc lý do rồi chấp thuận. Trước đó, lịch của bạn không thay đổi.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/calendar.dark.webp"><img src="assets/calendar.light.webp" width="100%" alt="Lịch: mở đề xuất chạy dài, đọc lý do và chấp thuận"></picture>

### Giữ liên lạc với mọi người

Thứ Sáu là sinh nhật Marcus và hai bạn đã năm tuần chưa gặp. Một cú nhấp là có bản nháp biết cả chuyện tập bán marathon.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/friend.dark.webp"><img src="assets/friend.light.webp" width="100%" alt="Trang tổng quan: một cú nhấp tạo bản nháp tin nhắn sinh nhật cho bạn bè"></picture>

<img src="assets/sun-1330.svg" width="100%" alt="13:30">

## Để các mô hình tranh luận

Gõ `/debate` trong cuộc trò chuyện và chọn hai hoặc ba mô hình phản biện. Mỗi mô hình viết một bản nháp, đọc các bản còn lại và bảo vệ bản tốt nhất. Helios gộp chúng lại và cho bạn thấy những phản đối chưa được giải quyết.

<img src="assets/debate.vi.svg" width="100%" alt="Ba mô hình viết nháp riêng, phản biện nhau tối đa ba vòng rồi đi đến một câu trả lời.">

```text
/debate gpt+claude+gemini Viết phần giới thiệu 30 giây cho ngày hội việc làm chiều nay.
```

<img src="assets/sun-1800.svg" width="100%" alt="18:00">

## Mang theo bên mình

Trên lịch có buổi chạy nhẹ sáu dặm. Kéo dòng thời gian dưới bầu trời để xem thời tiết rồi lên đường. Brain ở lại trên máy Mac, còn điện thoại kết nối qua mạng Tailscale của riêng bạn bằng passkey.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/weather.dark.webp"><img src="assets/weather.light.webp" width="100%" alt="Trang thời tiết: kéo dòng thời gian làm đổi mặt trời, mặt trăng, mây và nhiệt độ"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/phones.dark.webp"><img src="assets/phones.light.webp" width="100%" alt="Helios trên ba điện thoại: bản tin sáng, Command center và phòng của một tác nhân"></picture>

<img src="assets/sun-2315.svg" width="100%" alt="23:15">

## Đi ngủ thôi, ca đêm đã có tác nhân lo

Mỗi mảng công việc có một tòa nhà, mỗi tầng có một nhóm. Màu xanh là tác nhân đang làm việc, màu cam là đang chờ bạn. Giao việc cho ban đêm rồi đọc báo cáo vào buổi sáng. Xem một bản vá không bao giờ làm thay đổi mã của bạn.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/rooms.dark.webp"><img src="assets/rooms.light.webp" width="100%" alt="Bên trong Helios HQ: các tác nhân đi giữa những chiếc bàn trên ba tầng, một tác nhân đang chờ chấp thuận"></picture>

## Còn nhiều hơn trong cùng ứng dụng

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-markets.dark.webp"><img src="assets/more-markets.light.webp" width="100%" alt="Thị trường với biểu đồ trực tiếp"></picture><br>Thị trường với biểu đồ trực tiếp</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-team.dark.webp"><img src="assets/more-team.light.webp" width="100%" alt="Kênh nơi các tác nhân báo cáo công việc"></picture><br>Kênh nơi các tác nhân báo cáo công việc</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-jobs.dark.webp"><img src="assets/more-jobs.light.webp" width="100%" alt="Mọi tác vụ, đang chạy hay đang chờ"></picture><br>Mọi tác vụ, đang chạy hay đang chờ</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-work.dark.webp"><img src="assets/more-work.light.webp" width="100%" alt="Hồ sơ ứng tuyển và hạn chót"></picture><br>Hồ sơ ứng tuyển và hạn chót</td></tr>
</table>

<a id="privacy"></a>

## Biết rõ điều gì rời khỏi máy Mac

Helios kiểm tra mọi yêu cầu theo các quy tắc này trước khi chạy.

<img src="assets/rules.vi.svg" width="100%" alt="Ghi chú riêng chỉ dùng mô hình cục bộ, email được tóm tắt trên Mac, gửi tin cần passkey và mọi giao dịch mua đều bị từ chối.">

- **Ghi chú riêng ở lại với bạn.** Những ghi chú được đánh dấu cục bộ, như tiền bạc, sức khỏe và người thân, chỉ được các mô hình trên máy Mac của bạn đọc.
- **Bạn là người chấp thuận.** Cần passkey của bạn hoặc xác nhận trong ứng dụng Mac. Mỗi lần chỉ dùng cho một hành động, một lần duy nhất và hết hạn sau 10 phút.
- **Tiền bạc chỉ được đọc.** Mua hàng, chuyển khoản và giao dịch đều bị từ chối, kể cả khi bạn đã chấp thuận.
- **Không có gì mở ra công khai.** Brain chỉ chạy trên `127.0.0.1`, còn ứng dụng Mac và terminal dùng một socket chỉ bạn mở được.
- **Thông tin bí mật nằm trong `.env`.** Git bỏ qua tệp này. Đừng đặt thông tin đăng nhập trong tệp được theo dõi, kho ghi chú, nhật ký hay tham số lệnh.

## Các phần khớp với nhau ra sao

<img src="assets/flow.vi.svg" width="100%" alt="Điện thoại, ứng dụng Mac và terminal kết nối với một Brain, nơi làm việc với các mô hình, kho ghi chú và dịch vụ.">

| Thư mục | Vai trò |
| --- | --- |
| [`brain/`](../../brain) | Brain: trò chuyện, mô hình, đăng nhập, quyền, kho ghi chú, kết nối, tác vụ và phiên của tác nhân. Dùng Node 24 và TypeScript, không cần bước build. |
| [`app/`](../../app) | Giao diện cho máy tính và điện thoại, viết bằng JavaScript thuần, ghép thành một trang. |
| [`desktop/`](../../desktop) | Ứng dụng Electron cho macOS, có thanh menu, quả cầu nổi và terminal dự án. |
| [`cli/`](../../cli) | Ứng dụng terminal `helios`, viết bằng Ink. |
| [`ops/`](../../ops) | Các script cài đặt, sao lưu và launchd do bạn tự chạy. |

<a id="try"></a>

## Xem thử trong hai phút

Các lệnh này mở ứng dụng với dữ liệu mẫu. Không cần tài khoản, Brain hay khóa nào. Bạn cần macOS, Node.js 24 và Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

Khi ứng dụng mở ra, nhấn `⌘K` để tìm kiếm, mở **Agents** để ghé thăm thành phố và đổi giao diện trong **Settings**.

## Chạy thật

Khởi động Brain, rồi build và mở ứng dụng Mac trong một terminal khác. Các lệnh dùng `node@24` của Homebrew.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

Để có lệnh `helios`, chạy dòng này trong thư mục đã clone. `~/.local/bin` phải nằm trong `PATH`.

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

Ghi chú của bạn nằm trong `~/Helios/Vault`, trừ khi bạn đặt `HELIOS_VAULT`. Brain sẽ không khởi động nếu thư mục đó nằm trong kho Git hoặc thư mục đồng bộ đám mây. Mô hình cục bộ, giọng nói và các dịch vụ kết nối là tùy chọn, mỗi thứ cần thiết lập riêng. Để truy cập từ điện thoại, sao lưu và tự chạy khi đăng nhập, hãy làm theo [`ops/README.md`](../../ops/README.md).

<a id="need"></a>

## Chỉ thêm những gì bạn cần

Bạn không phải thiết lập mọi thứ cùng lúc. Mỗi dòng hoạt động mà không cần các dòng bên dưới, trừ khi có ghi chú khác.

| Bạn thêm | Bạn có |
| --- | --- |
| Không gì cả | Toàn bộ ứng dụng với dữ liệu mẫu |
| Lệnh `claude` hoặc `codex` đã đăng nhập | Trò chuyện, trò chuyện dự án, `/debate` và ứng dụng terminal |
| `llama-server` và một mô hình cục bộ | Ghi chú riêng tư, bản tin buổi sáng, tóm tắt email và câu trả lời khi ngoại tuyến |
| Đăng nhập Google | Lịch và tài liệu của bạn. Email cần thêm mô hình cục bộ |
| Tailscale | Helios trên điện thoại, có khóa truy cập và thông báo |
| Whisper và Kokoro, hoặc Voicebox | Đọc chính tả và trả lời bằng giọng nói, xử lý ngay trên máy Mac |

<a id="works"></a>

## Hoạt động với những gì bạn đang dùng

| Dùng cho | Hoạt động với |
| --- | --- |
| Trò chuyện | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp |
| Lập trình | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| Duyệt mã | GitHub, GitLab, Bitbucket |
| Hằng ngày | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| Sức khỏe | Apple Health, Strava, Garmin |
| Tiền bạc và dự án | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| Giọng nói | Whisper, Kokoro, Voicebox |

Các dịch vụ được kết nối chỉ ở chế độ đọc, trừ Google Calendar và Gmail. Helios chỉ ghi vào đó khi bạn chỉnh sửa hoặc chấp thuận.

<a id="questions"></a>

## Câu hỏi

<details>
<summary><b>Tôi có phải trả tiền không?</b></summary>

Helios không có gói thuê bao riêng. Nó dùng gói Claude và ChatGPT bạn đang có qua công cụ dòng lệnh của họ, mô hình trên máy Mac, hoặc hạn mức miễn phí của Groq, Gemini và OpenRouter. Nó không bao giờ hỏi khóa API của Anthropic hay OpenAI.

</details>

<details>
<summary><b>Tôi cần máy Mac như thế nào?</b></summary>

Với mô hình đám mây, chỉ cần máy chạy được macOS và Node.js 24. Mô hình cục bộ cần bộ nhớ tương ứng với kích thước: mô hình mặc định có dung lượng tải về 111 GB, và bạn có thể chọn một mô hình GGUF nhỏ hơn từ Hugging Face ngay trong ứng dụng.

</details>

<details>
<summary><b>Điều gì xảy ra khi tôi chạm giới hạn của gói?</b></summary>

Ở chế độ **Auto**, Helios chuyển sang mô hình cục bộ, hoặc sang nhà cung cấp miễn phí nếu chưa tải mô hình nào. Nếu bạn tự chọn Claude hoặc Codex, nó sẽ chờ đến khi giới hạn được đặt lại.

</details>

<details>
<summary><b>Có dùng được khi ngoại tuyến không?</b></summary>

Có, khi đã tải một mô hình cục bộ. Trò chuyện, ghi chú và tìm kiếm vẫn hoạt động, còn các dịch vụ sẽ cập nhật khi có mạng trở lại.

</details>

<details>
<summary><b>Tác nhân có thể sửa tệp của tôi mà không hỏi không?</b></summary>

Dự án bắt đầu ở chế độ hỏi trước khi sửa tệp và chạy lệnh, và bạn có thể đổi cho từng dự án. Trong thư mục bạn cấp quyền bằng `ops/grant-folder.sh`, Cursor, OpenCode, Hermes và Antigravity làm việc mà không hỏi.

</details>

<details>
<summary><b>Có chạy trên Windows hay Linux không?</b></summary>

Không. Brain dựa vào sandbox của macOS. Tuy vậy, bạn vẫn có thể mở Helios trong trình duyệt trên thiết bị khác thuộc mạng Tailscale của mình.

</details>

<details>
<summary><b>Brain không khởi động. Tôi nên kiểm tra gì?</b></summary>

Kiểm tra xem `node --version` có hiện 24 không và kho ghi chú có nằm ngoài kho Git và thư mục đồng bộ không. Lý do được in ra trong terminal. Khi đang chạy, `curl -s 127.0.0.1:4100/api/health` sẽ phản hồi.

</details>

## Kiểm tra thay đổi của bạn

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

Kiểm tra nhanh gồm kiểu dữ liệu, build ứng dụng, các bài test của Brain và một bài test ngắn trên trình duyệt. Kiểm tra đầy đủ thêm các công cụ Rust, CLI, trình duyệt, Electron, vận hành và giọng nói. Test chỉ dùng dữ liệu tạm, không bao giờ đụng đến kho ghi chú hay tài khoản thật. Hãy đọc [`AGENTS.md`](../../AGENTS.md) trước khi đóng góp.

## Đọc thêm

- [`docs/guide.md`](../../docs/guide.md): Dùng hằng ngày: tải tệp, hàng đợi, phím tắt và Brain từ xa
- [`docs/cli.md`](../../docs/cli.md): Ứng dụng terminal và quy tắc quyền
- [`docs/desktop-companion.md`](../../docs/desktop-companion.md): Quả cầu nổi, đọc chính tả và ngữ cảnh màn hình
- [`desktop/README.md`](../../desktop/README.md): Ứng dụng Mac
- [`ops/README.md`](../../ops/README.md): Vận hành, sao lưu và khôi phục
- [`app/DESIGN.md`](../../app/DESIGN.md): Giao diện trông và hoạt động ra sao
- [`app/DATA-CONTRACTS.md`](../../app/DATA-CONTRACTS.md): Dữ liệu ứng dụng cần từ Brain
- [`AGENTS.md`](../../AGENTS.md): Quy trình phát triển và quy tắc bảo mật

Helios là dự án cá nhân dành cho một người chủ duy nhất. Đây không phải dịch vụ lưu trữ sẵn. Những bước liên quan đến dịch vụ macOS, quyền thư mục, thông tin đăng nhập hay mạng đều do bạn tự chạy.
