# 買い物表（個人用PWAアプリ）

## 収録ファイル
- `index.html` / `style.css` / `app.js`：アプリ本体
- `manifest.json` / `sw.js` / `icons/`：iPhoneのホーム画面追加＆オフライン動作用ファイル
- `initial-data-template.json`：初期データ作成用テンプレート（※公開リポジトリには含めず、ローカルや非公開ストレージで管理してください）

## 1. GitHub Pages での公開手順
1. GitHubで新しいリポジトリを作成します（推測されにくいランダムな英数字名にすると安心です。例：`km-app-8x4k2`）。
2. **`initial-data-template.json` を除いた**全ファイル（`index.html`, `style.css`, `app.js`, `manifest.json`, `sw.js`, `icons/`）をアップロード（`git push`）します。
3. GitHubリポジトリの **Settings ＞ Pages ＞ Source** で `Deploy from a branch`（`main` / `/(root)`）を選択して保存します。
4. 数分後に発行される `https://<ユーザー名>.github.io/<リポジトリ名>/` をiPhoneのSafariで開きます。

## 2. サプライズ当日のiPhoneセットアップ手順
1. 相手のiPhoneの **Safari** で公開URLを開く。
2. 画面下部の共有ボタン（□↑）＞ **「ホーム画面に追加」** をタップ。
3. ホーム画面に追加された「買い物表」アイコンから起動。
4. 下部タブの **「設定」** から、事前に作成した初期データJSONを読み込む（ファイルまたはLINE/AirDropで送ったJSONテキストを貼り付け）。
5. 試しに1つ商品の「価格を入れる」を開き、位置情報の許可ダイアログが出たら **「Appの使用中は許可」** を選択。
   - 念のため iPhoneの「設定 ＞ アプリ ＞ Safari ＞ 位置情報」が「確認」または「このAppの使用中」になっていることを確認。

## 3. 初期データ（店舗の緯度・経度）の調べ方
1. Googleマップで対象店舗を長押し（PCなら右クリック）すると、緯度・経度（例：`35.082345, 137.156789`）が表示されます。
2. `initial-data-template.json` の `lat`（緯度）と `lng`（経度）に貼り付けて保存します。

## 4. 複数PC間での共有・修正方法
- 別のPCでは `git clone` でリポジトリを取得し、修正後は `sw.js` の `CACHE_NAME`（例：`kaimonohyo-v1.0.1`）と `app.js` の `APP_VERSION` を1つ上げて `git push` すると、相手のiPhoneに自動で更新バナーが表示されます。
