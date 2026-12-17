# ANIMALS SKILL LAB V1.7.4

ANIMALS の DJ 実技指導アプリ。GitHub Pages 向けの静的フロントと Supabase の Auth、PostgreSQL、Private Storage、Edge Function で構成します。PC へのインストールやターミナル操作は不要です。

## V1.7.4 受講生選択UI

講師側だけに担当する受講生名の選択メニューを表示し、「担当ペア」の見出しを削除。受講生側では選択欄を非表示にします。受講生は既定の担当ペアを使用します。認証・権限・データベースは変更ありません。SKILLSの評価履歴は各項目の自己評価・講師評価を合わせて直近5件のみ表示します。

## V1.7.3 評価選択UI

評価フォーム内に5つの半透明な選択肢を直接表示し、システムの選択ポップアップを廃止。評価の保存・キャンセル、評価履歴とステージ解放条件は従来どおりです。

## V1.7.2 ディスクラベル調整

REQUIRED MASTERY の文字を円の内側に収め、PC・スマートフォンとも外周リングとの間隔を確保。機能・データ・設定に変更はありません。

## V1.7.1 表示調整

ジョグのロゴ・習得率・キャプションを独立した3段に配置し、全17ステージの英単語を途中で改行しないよう調整。データや設定の変更は不要です。

## V1.7 デザインアップデート

既に V1.3〜V1.5.1 を利用中の場合、GitHub Pages のフロント更新だけで利用できます。SQL の追加、パスワード再発行、Supabase の設定変更は不要です。公式ロゴはそのまま使用し、Michroma、Barlow Condensed、Inter、Noto Sans JP を同梱（外部フォント通信不要）。ジョグダイヤル型習得率メーター、スポットライト、LEDステージマップ、ページ遷移、習得率カウントアップ、ステージ解放通知を実装。MOTION ON/OFF と OS の視覚効果を減らす設定を尊重します。フォントのライセンスは public/licenses に同梱しています。

## 管理者の初期設定（ブラウザのみ）

### V1.2 からの更新

1. 対象プロジェクトとバックアップを確認し、検証環境で先に試します。最新版の 006 適用済みなら [007_curriculum.sql](supabase/migrations/007_curriculum.sql) のみが必要です。認証関数やアカウントの再設定は不要です。
2. SQL Editor → New query で 007 の全文を一括実行します。旧標準 10 項目は position 1〜10 で識別し、同じ ID のまま名称・説明・位置・級を標準化します。手動で位置を変更した環境では適用前に対応を確認してください。各位置を一意に特定できなければ処理を中止します。エラー時はデータを削除せず原因を確認してください。
3. 次の確認結果は順に 60、29、既存の独自項目数です。007 を再実行しても固定項目は増えません。承認後に V1.3 画面を配信し、再読み込みしてください。

```sql
select count(*) filter (where curriculum_no between 1 and 60) as required,
       count(*) filter (where curriculum_no between 61 and 89) as extra,
       count(*) filter (where curriculum_no is null) as custom
from public.skills;
```

### 新規セットアップ

1. [Supabase](https://supabase.com/dashboard/project/qqxrmxerftfspgyrhosp) で Tokyo、Free、Project URL、Publishable key を [src/main.js](src/main.js) と照合します。Authentication で一般登録と匿名ログインを無効にし、内部識別用の Email パスワード認証だけ有効にします。実メールでのユーザー作成は不要です。Data API に public を含め、lab_private は含めません。
2. SQL Editor → New query で未適用分だけ順に全文を貼り、各ファイルを一度ずつ Run します。[001 基本 DB](supabase/migrations/001_lab.sql) → [002 試行制限](supabase/migrations/002_login_limit.sql) → [003 V1 機能](supabase/migrations/003_v1.sql) → [004 課題編集](supabase/migrations/004_missions.sql) → [006 段階](supabase/migrations/006_skill_levels.sql) → [007 カリキュラム](supabase/migrations/007_curriculum.sql)。005 はありません。001 は新規環境専用です。003 は既存テーブルを維持し、提出ごとのレビューと提出音源に一意制約を追加します。既存の重複でエラーになった場合はデータを消さずに中断してください。Storage の lab-audio が Private、ファイル上限 50,000,000 バイトで、他の緩いポリシーがないこと、組織の Usage とプロジェクト上限も確認します。
3. Edge Functions → Secrets で LAB_PEPPER を設定します。既存の値は維持してください。新規ならパスワードマネージャーでランダムな英数字 32 文字以上を生成して安全に保管します。変更すると全員の再発行が必要です。標準の SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY、SUPABASE_ANON_KEY は関数内だけで使います。
4. Edge Functions → lab-login → Code（新規は Deploy a new function → Via Editor）に [index.js 全文](supabase/functions/lab-login/index.js) を貼って Deploy。関数名は lab-login とし、ログイン前に使うこの関数だけ Verify JWT with legacy secret を OFF にします。RLS は有効に保ちます。

### 初回発行・パスワード変更

- 初回は LAB_ROTATE_UID が未設定であることを確認します。再発行時だけ Authentication → Users で本人の UID を照合し、先に LAB_ROTATE_UID に設定して反映を待ちます。再発行は指定した本人の内部識別子と認証情報を更新し、UID と履歴を維持します。
- Secrets に一時鍵 LAB_ISSUE_SECRET を設定します。LAB_PEPPER や利用者パスワードとは独立したランダムな英数字 32 文字以上を毎回新しく生成します。関数の Test で POST、Content-Type は application/json とし、次の値を置換して送信します。

```json
{"action":"issue","secret":"一時鍵に置換","code":"本人専用の新しいアクセスパスワードに置換"}
```

- 管理者が利用者ごとに異なる 8〜128 文字を指定します。大文字・小文字・空白は区別し、制御文字は不可です。推測されやすいもの、既知の漏洩、現在使用中の値は拒否します。応答には UID だけが返ります。新規発行は成功ごとに 1 アカウント作られるため、Jerry と Tiffany を取り違えずに記録します。本人にはパスワードだけを安全に渡してください。鍵・UID・パスワード・トークンを GitHub やチャット、ログに貼らないでください。
- 発行後すぐに LAB_ISSUE_SECRET を削除し、反映後に LAB_ROTATE_UID も削除して Test の入力を消します。発行が無効になったことを確認します。初回だけ [bootstrap.sql](supabase/bootstrap.sql) の 2 つの UID を置換して SQL Editor で実行します。既存ペアには再実行しません。漏洩時には既存セッションの無効化も確認します。発行済み JWT は期限まで有効な場合があります。

## V1.3 カリキュラム

必修は各 5 項目。初級は STAGE 01〜04、中級は 05〜08、上級は 09〜12 です。前の全ステージについて、担当ペアの最新講師評価がすべて ◎ になると次のステージが開きます。自己評価は判定に含みません。60 項目達成で SCRATCH（8）、TURNTABLISM（6）、STEMS PERFORMANCE（5）、HYBRID DJ（5）、SHOW PERFORMANCE（5）を同時に解放します。

未評価・○・△・× に戻ると後続を再ロックします。DB でも新規評価と対象追加を拒否します。既存の評価や課題リンク、音源、添削は保持し、再解放時に引き継ぎます。既存課題は引き続き参照できます。固定項目は管理者画面からも変更できません。独自項目は各級の先頭ステージ（01・05・09）と連動して表示し、解放条件と習得率から除外します。

## 使い方

- **HOME** で（講師のみ）受講生を切り替え、習得率、レーダー、未提出課題、最新の講師評価3件、通知、音源、容量を確認します。習得率は講師の最新評価が ◎ の数を必修 60、番外編 29 でそれぞれ割ります。再ロック中の保持済み評価も含みます。レーダーは最初の未達ステージ、必修完了後は最初の未達番外編、全達成後は EX.05 を表示します。レーダーの中心は × と未評価で共通です。直下の一覧で区別できます。
- **SKILLS** で Tiffany は自己評価、Jerry は講師評価を記録します。◎・○・△・×・未評価とコメントは追記履歴です。各スキルの「評価履歴」を展開すると、自己・講師双方を合わせた直近5件の評価、日時、コメントだけが表示されます。古い記録はデータベースに保持され、追加表示は行いません。画面全体の GROWTH HISTORY 枠は廃止しました。管理者は独自スキルと親子関係を編集できます。
- **MISSION** で講師が課題と対象スキルを作成し、必要に応じてお手本を添付します。受講者が練習開始・音源提出、講師が評価開始・レビューを行います。再提出でも提出履歴を残します。
- **AUDIO LAB** で双方が練習・自由練習・見本音源を投稿できます。提出は MISSION から行います。試聴で波形をタップするか標準プレイヤーで移動し、現在位置にコメントを付けます。時刻ボタンで移動、返信、本人のコメント編集・削除ができます。iPhone の音量は端末ボタンを使います。
- **同期** は表示中 20 秒ごとと画面復帰時です。編集中は一時停止し、変更時だけ RLS 対象のデータを再取得します。通知はアプリ内です。エラー時は保存結果を確認してから再試行してください。

## 運用と制限

- Auth はアクセスパスワードから HMAC-SHA-256 と永続鍵で内部識別子と認証用パスワードを別々に導出します。同じ入力は同じ内部識別子になるため Auth の一意制約で重複を防ぎます。従来の 48 桁コードも有効です。セッションはタブの sessionStorage に保持し、SDK が更新します。ログアウトは現在のセッションが対象です。
- 発行・再発行のみ zxcvbn で推測回数を評価し、無料の [Pwned Passwords](https://haveibeenpwned.com/API/v3#PwnedPasswords) に SHA-1 の先頭 5 桁だけを送ります。照会不能時も発行を拒否します。通常ログインには外部照会がありません。401 は拒否理由を区別しません。発行できない場合は一時鍵、強度、重複、外部接続と試行制限を確認します。
- パスワード単独では 1 回の推測が全員を対象にするため、人数が増えるほど危険が増します。制限は全端末・発行を含め合計 60 秒で 30 回、連続で約 43,200 回/日です。推測回数の推定は安全保証ではありません。8 文字は下限です。使い回さず 16 文字以上のランダム値を推奨します。集中アクセス時は正規利用者も一時的に制限されます。
- MP3（320 kbps 推奨）、WAV、M4A が対象です。1 ファイル 50 MB、合計 1 GB、80% で警告します。アップロード中の予約を含むアプリ専用の容量です。空の予約は 1 時間で容量計算から外れます。通信中断後は AUDIO LAB で送信確認または削除を選びます。削除は投稿者のみです。メタデータ、提出、評価、添削は残ります。
- 波形は実音源から 512 区間のピークを取得します。端末で分割デコードできず、8 分または 20 MB を超える場合などはメモリ保護のため標準プレイヤーだけを使います。署名 URL の期限は再生 2 時間、保存 2 分です。URL を第三者に共有しないでください。期限切れ時は開き直します。

## 検証と公開

Actions は Node 24 で npm ci → npm run build → npm test を実行します。PGlite の模擬 Auth・Storage と Chromium の模擬 API で検証します。Linux Chromium の短い試験音源では MP3、WAV、M4A、AAC、FLAC が再生可、AIFF は非対応でした。単体 AAC・FLAC・AIFF はアップロード前に対象形式へ変換してください。

マージ前に実際の Edge Function からの漏洩照会、両者のログイン、未認証・担当外アカウントの API 拒否、Storage の送信・署名・削除、2 端末の同期、iPhone Safari と実際の Free 枠を確認します。SQL Editor の管理者実行では RLS 検証になりません。クラウドから Supabase と漏洩照合先への接続は HTTP 403 で未検証です。

管理者承認までマージ・公開を保留します。承認後は GitHub Settings → Pages → Source で GitHub Actions を選び、Actions → Validate and publish Pages → Run workflow で main と公開チェックを選んだ場合に限り配信します。PR・マージでは自動公開しません。
