# ANIMALS SKILL LAB

ANIMALS 公式 DJ 育成プラットフォーム。Phase 1 はログイン、本人プロフィール表示、ログアウトとデータ基盤まで。評価・課題・音源画面は後続フェーズで追加します。

## 初期設定（管理者・ブラウザのみ）

1. [Supabase](https://supabase.com/dashboard/project/qqxrmxerftfspgyrhosp) でプロジェクト参照 ID が `qqxrmxerftfspgyrhosp`、リージョンが Tokyo、組織プランが Free か確認します。Connect / Settings の Project URL と API Keys の Publishable key を [src/main.js](src/main.js) と照合してください。異なる場合は作業を止め、接続先を確認します。Secret、service_role、DB パスワードは使いません。
2. Authentication の設定で Allow new users to sign up と匿名ログインをオフ、Email のみ有効にします。不要なプロバイダーを無効化します。Data API は public を公開対象にします。既存のユーザー、重複するテーブル、storage.objects に広範な許可ポリシーがない新規プロジェクト用です。既存環境では適用前に権限と競合を確認してください。
3. SQL Editor → New query に [001_lab.sql](supabase/migrations/001_lab.sql) の全文を貼り付け、一度だけ Run。エラー時は再実行前に原因を確認します。Storage で lab-audio が Private、最大 50,000,000 バイトであることと、プロジェクトの File size limit、Usage の利用枠を確認します。1 GB は設計値です。総容量制限と書き込み・削除は Phase 4 で追加します。現時点では音源を登録しないでください。
4. Authentication → Users → Add user → Create new user で Jerry と Tiffany を別々のメールアドレス、固有の強いパスワードで作成します。本人のアドレスと確認済みの場合のみ Auto Confirm User を使います。パスワードは本人へ安全に共有し、GitHub に保存しません。
5. [bootstrap.sql](supabase/bootstrap.sql) を別の New query に貼り、2 か所の UID を Users の各 User UID に置換します。Jerry が管理者になることを再確認して一度だけ Run。Table Editor で profiles 2 行、pairs 1 行、skills 10 行、ratings 0 行を確認します。
6. 公開前に別々のブラウザで両者のログイン、表示名・色・役割、再読み込み、ログアウトを確認します。実プロジェクトの未認証 API、無関係なテストアカウントからの行取得・音源取得が拒否されることも確認してください。SQL Editor の通常の管理者実行は RLS を迂回します。

## 認証とデータ

Supabase Auth のメール＋パスワード方式です。アカウントの一覧を公開せず、ブラウザの自動入力を使えます。パスワード単独では Auth のユーザーを特定できません。タブ内の sessionStorage にセッションを保持し、SDK が更新します。ログアウト対象は現在のセッションです。発行済み JWT は有効期限まで利用できるため共有端末では注意してください。

- profiles に管理者・講師・受講者を定義します。ロールと pairs の割り当ては SQL 管理者のみ変更できます。講師は担当ペアのみ、受講者は自分のペアのみ参照できます。admin は共通スキルも編集できます。
- skills は親項目に対応します。ratings は評価者と時刻を自動記録する追記履歴です。著者とペアから自己・講師評価を区別します。未評価は行なしまたは NULL、0〜3 は × △ ○ ◎ です。
- missions、mission_skills、submissions、reviews は課題、対象スキル、再提出を含む提出、講師判定を保持します。提出者と判定者は固定ペアから決まります。状態遷移の自動化は Phase 3 です。
- audio はファイル削除後も残すメタデータ、comments はミリ秒位置と返信、notifications は本人専用です。Private Bucket の読み取りには ペアUUID/音源UUID.拡張子 と未削除メタデータの一致が必要です。通知発行は後続実装です。

## 検証と公開

PR の Actions が Node 24 で npm ci → npm run build → npm test を実行します。クラウド開発時は同じ手順と npm run dev を使用できます。テストは PGlite 上の簡易 Auth・Storage スキーマと Chromium の模擬 API を使い、本番には接続しません。実機 Safari、実際の Supabase と GitHub Pages は別途確認が必要です。

管理者承認後に限り、マージ後に GitHub Settings → Pages → Source で GitHub Actions を選択します。Actions → Validate and publish Pages → Run workflow で main と公開チェックを選んだ場合のみ配信します。PR とマージでは自動公開しません。Vite は相対パスとハッシュ付きアセットを生成します。GitHub Free の Pages は公開リポジトリが前提です。非公開の場合は公開範囲を変更せず管理者に確認してください。
