# Turning on sign-in

Accounts, passwords and reset emails are handled by Firebase Authentication. Until these steps are done the
sign-up page says sign-in is not set up, and the game works as before.

## Steps (you do these, with your Google account)

1. Open https://console.firebase.google.com and create a project. The free plan is enough to start.
2. In the project, open **Authentication**, press **Get started**.
3. Under **Sign-in method**, turn on **Email/Password** and **Google**.
4. Open **Project settings** (gear icon) and copy the **Web API key**.
5. In the Google sign-in method, open **Web SDK configuration** and copy the **Web client ID**.
6. Under **Authentication > Settings > Authorized domains**, add `devopsgame.vercel.app`.
7. Open https://console.cloud.google.com/apis/credentials (same project), open the Web client, and under
   **Authorized JavaScript origins** add `https://devopsgame.vercel.app` and `http://localhost:8765`.
8. Put the two values in `engine/auth-config.js`:

       apiKey: 'your Web API key',
       googleClientId: 'your Web client ID'

Both values are meant to be public. Never add a client secret or a service account file to this project.

## What works where

| | Email and password, reset email | Google button |
|---|---|---|
| Website | yes | yes |
| Android and Windows apps | not tested | no, Google does not allow it there |
| Private claude.ai page | no, it blocks outside connections | no |

## Good to know

- The reset email comes from Firebase. You can change its wording under **Authentication > Templates**.
- Signing in does not yet move progress between devices: it is still saved in each browser.
- You will be holding people's names and email addresses. Tell your players that, and delete an account
  from **Authentication > Users** if someone asks.
- The user list in that same screen serves as a simple dashboard until a real one is built.
