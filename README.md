# ANIMALS SKILL LAB

Phase 1 は個別アクセスパスワードだけでログインし、本人のプロフィールを表示します。管理者も受講者も実メール・氏名の入力やアカウント選択は不要です。端末のターミナル操作も不要です。

## 管理者のブラウザ設定

1. [Supabase 管理画面](https://supabase.com/dashboard/project/qqxrmxerftfspgyrhosp) でプロジェクト ID、Tokyo、Free、Project URL と Publishable key を [src/main.js](src/main.js) と照合します。Authentication で Allow new users to sign up と匿名ログインを無効にし、Email のパスワード認証だけ有効にします。内部識別子を Auth で使うためです。実メールでユーザーを作成しないでください。
2. **001 適用済みの場合は再実行しません。** 新規の空プロジェクトだけ [001_lab.sql](supabase/migrations/001_lab.sql) を先に実行します。SQL Editor → New query で [002_login_limit.sql](supabase/migrations/002_login_limit.sql) の全文を貼って Run。Data API で public を公開対象にし、lab_private は含めません。Storage の lab-audio が Private、50,000,000 バイト上限で、別の広い許可ポリシーがないことを確認します。
3. Edge Functions → Secrets でパスワードマネージャーなどを使い、別々にランダム生成した英数字各48文字以上を LAB_PEPPER と LAB_ISSUE_SECRET に設定します。前者は永続鍵です。安全にバックアップし、変更すると全員の再発行が必要です。後者は発行時だけ設定する一時鍵です。初回は LAB_ROTATE_UID が未設定であることを確認します。標準の SUPABASE_URL、SUPABASE_ANON_KEY、SUPABASE_SERVICE_ROLE_KEY は関数内でのみ使用します。鍵や UID を GitHub、チャット、画面共有、フロントの環境変数に載せないでください。
4. Edge Functions → Deploy a new function → Via Editor で名前を **lab-login** にし、[index.js](supabase/functions/lab-login/index.js) 全文でエディターのサンプルを置き換えて Deploy。ログイン前の呼び出し用に、この関数だけ Details / Settings の **Verify JWT with legacy secret** を OFF にして保存します。DB の RLS は有効のままです。
5. 関数の Test で POST、Content-Type を application/json にして次の JSON の値を一時鍵に置換し、1 人ずつ送信します。1 回の成功ごとに新しい Auth ユーザーが作成されます。返った uid と code をその場で本人別に安全に保管し、code だけを本人に安全な経路で渡します。Jerry、Tiffany の順で記録し、取り違えないでください。応答をログやスクリーンショットに保存しないでください。

```json
{"action":"issue","secret":"一時鍵に置換"}
```

6. すぐに **LAB_ISSUE_SECRET を Secrets から削除**し、Test の入力を消します。設定の反映後、発行要求が 401 で拒否されることを確認します。LAB_PEPPER は削除しません。初回のみ [bootstrap.sql](supabase/bootstrap.sql) の UID 2 か所を置き換えて SQL Editor で一度だけ実行します。Table Editor で profiles 2 行と pairs の担当関係、skills 10 行を確認します。既存プロフィールがある場合は次節の再発行手順を使います。

### 既存ユーザーの移行・紛失時の再発行

新規作成はせず、管理者が Authentication → Users で対象の UID を本人と照合します。Edge Functions → Secrets に LAB_ROTATE_UID としてその UID を先に設定し、反映後に新しい LAB_ISSUE_SECRET を設定します。手順 5 を対象者につき一度だけ実行します。対象 Auth ユーザーの内部識別子とパスワードを更新し、UID、プロフィール、ペア、履歴を維持します。旧認証情報は使えなくなります。返った UID を照合し、一時鍵を先に削除してから LAB_ROTATE_UID も削除します。bootstrap.sql は再実行しません。漏えい時は既存セッションの失効も確認してください。発行済み JWT は期限まで有効な場合があります。

## マージ前の実環境確認

- まず関数の Test で POST 本文を `{"code":"本人のアクセスパスワード"}` にして Auth トークンが返ることを確認します。誤入力時は一律 401 です。実際のトークンは共有しません。
- 非公開のクラウド開発画面で両者のログイン、本人名・テーマ・権限、再読み込み、ログアウトを確認します。未認証と無関係なテスト利用者による別ペアのデータ・非公開音源へのアクセスを実際の Data API / Storage API で検証します。SQL Editor の管理者実行では RLS 検証になりません。本番音源の書き込みは Phase 4 まで行いません。
- 実環境の確認と管理者承認が済むまでマージ・公開しません。

## 認証とデータ

関数が暗号学的乱数で 192 ビットのアクセスパスワード（小文字の16進数48桁）を発行します。HMAC-SHA-256 と別々の用途ラベルで予約ドメインの内部識別子と Auth 用パスワードを導出します。アクセスパスワードの保存やユーザー一覧の走査はしません。通常ログインでは Auth のセッショントークンだけを返し、以降は本人の JWT と RLS でアクセスします。SDK がタブの sessionStorage にセッションを保持・更新し、ログアウトは現在のセッションを対象とします。

試行制限は全インスタンス合計で最初の試行から60秒間に30回です。成功・失敗・発行を含み、制限の確認に失敗した場合も拒否します。集中すると正規利用者も一時的にログインできません。制限は関数経由に適用され、Auth 自体の制限は Supabase 側で管理します。

- profiles に管理者・講師・受講者を定義します。ロールと pairs の割り当ては SQL 管理者のみ変更できます。講師は担当ペアのみ、受講者は自分のペアのみ参照できます。admin は共通スキルも編集できます。
- skills は親項目に対応します。ratings は評価者と時刻を自動記録する追記履歴です。著者とペアから自己・講師評価を区別します。未評価は行なしまたは NULL、0〜3 は × △ ○ ◎ です。
- missions、mission_skills、submissions、reviews は課題、対象スキル、再提出を含む提出、講師判定を保持します。提出者と判定者は固定ペアから決まります。状態遷移の自動化は Phase 3 です。
- audio はファイル削除後も残すメタデータ、comments はミリ秒位置と返信、notifications は本人専用です。Private Bucket の読み取りには ペアUUID/音源UUID.拡張子 と未削除メタデータの一致が必要です。通知発行は後続実装です。

## 検証と公開

PR の Actions が Node 24 で npm ci → npm run build → npm test を実行します。クラウド開発時は同じ手順と npm run dev を使用できます。テストは PGlite 上の簡易 Auth・Storage スキーマと Chromium の模擬 API を使い、本番には接続しません。実機 Safari、実際の Supabase と GitHub Pages は別途確認が必要です。

管理者承認後に限り、マージ後に GitHub Settings → Pages → Source で GitHub Actions を選択します。Actions → Validate and publish Pages → Run workflow で main と公開チェックを選んだ場合のみ配信します。PR とマージでは自動公開しません。Vite は相対パスとハッシュ付きアセットを生成します。GitHub Free の Pages は公開リポジトリが前提です。非公開の場合は公開範囲を変更せず管理者に確認してください。
