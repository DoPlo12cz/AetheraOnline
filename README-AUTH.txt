AETHERA — private multi-account web edition

UPLOAD/REPLACE THESE FILES IN THE ROOT OF YOUR EXISTING GITHUB REPOSITORY:
  server.js
  index.html
  style.css
  app.js
  login.js
  login.css
  package.json

Keep your existing Dockerfile, railway.json, Procfile and other deployment files.
Do not use AETHERA-server.js; it is not part of this package.

RAILWAY VARIABLES
For each account, create a matching username/password pair. The ID can contain
uppercase letters, numbers and underscores:

ACCOUNT_OWNER_USERNAME=DoPlo12
ACCOUNT_OWNER_PASSWORD=choose-a-long-unique-password
ACCOUNT_GUEST_USERNAME=Guest
ACCOUNT_GUEST_PASSWORD=another-long-unique-password

Add more pairs with another ID whenever needed. After changing variables,
redeploy/restart the Railway service. Never put passwords in GitHub or share them.

Keep existing GEMINI_API_KEY and DATA_DIR variables. For persistent account data,
DATA_DIR should point to the mounted Railway volume, normally /data.

BEHAVIOUR
- All app routes and APIs require login.
- Each username has separate memory, settings and chat history.
- Settings contains Log out and Switch account. Both end the current session
  and return to the login page; choose another account there.
- Sessions are held in server memory and a Railway restart/redeploy signs users out.
- Existing single-account data is not automatically migrated into an account.

DEPLOY
Commit the listed files to GitHub. Railway should redeploy from the repository.
Check the deployment logs if the service fails to start.
