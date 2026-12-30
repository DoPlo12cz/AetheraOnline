AETHERA — three-account private login

FILES TO REPLACE/ADD IN YOUR EXISTING GITHUB REPOSITORY
- Replace server.js, app.js, index.html, style.css, package.json
- Add login.js and login.css

RAILWAY VARIABLES (add any number of accounts)
Use a unique ID in each pair of variable names. Example:

ACCOUNT_OWNER_USERNAME=Owner
ACCOUNT_OWNER_PASSWORD=choose-a-long-unique-password
ACCOUNT_GUEST1_USERNAME=Guest1
ACCOUNT_GUEST1_PASSWORD=choose-another-long-unique-password

To add another account later, simply add another pair:
ACCOUNT_FRIEND_USERNAME=Friend
ACCOUNT_FRIEND_PASSWORD=another-long-unique-password

The ID can contain letters, numbers and underscores. Every account needs both variables.

Keep existing GEMINI_API_KEY and any other AI variables. Keep DATA_DIR=/data if you already use a Railway persistent volume.

IMPORTANT
- You can configure one account or many; there is no fixed three-account limit. Incomplete variable pairs are ignored.
- Login sessions are held in server memory and expire after 7 days; redeploy/restart logs everyone out.
- Each account's AETHERA data is stored in a separate JSON file under DATA_DIR.
- Use Railway HTTPS/public domain. The session cookie is Secure in production.
- Existing data in the old single-user aethera.json is not automatically assigned to any account. Back it up before deploying this change.
