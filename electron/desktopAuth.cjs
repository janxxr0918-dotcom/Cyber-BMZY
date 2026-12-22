const crypto = require('crypto');

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';

function generateOAuthRandomToken() {
  return crypto.randomBytes(16).toString('hex');
}

function getFirebaseAuthHandlerUrl(authDomain) {
  const cleanDomain = String(authDomain || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (!cleanDomain || !/^[a-zA-Z0-9.-]+$/.test(cleanDomain)) {
    throw new Error('Invalid Firebase authDomain');
  }
  return `https://${cleanDomain}/__/auth/handler`;
}

function buildGoogleOAuthUrl({ clientId, authDomain, nonce, state }) {
  const cleanClientId = String(clientId || '').trim();
  if (!cleanClientId) {
    throw new Error('Missing Firebase oAuthClientId');
  }
  const redirectUri = getFirebaseAuthHandlerUrl(authDomain);
  const params = new URLSearchParams({
    client_id: cleanClientId,
    redirect_uri: redirectUri,
    response_type: 'id_token token',
    scope: 'openid email profile',
    nonce: String(nonce || generateOAuthRandomToken()),
    state: String(state || generateOAuthRandomToken()),
    prompt: 'select_account',
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

/**
 * Inspect a navigation/redirect URL to check whether Google returned an OAuth2
 * credential callback to Firebase's authorized /__/auth/handler URI.
 *
 * Returns:
 *   - null if URL is not the Firebase auth handler callback
 *   - { matched: true, pendingHash: true } if it hit /__/auth/handler without hash/query yet
 *   - { matched: true, idToken, accessToken } on success
 *   - { matched: true, error } on OAuth failure or state mismatch
 */
function parseGoogleOAuthCallbackUrl(rawUrl, authDomain, expectedState) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  let expectedHandler;
  try {
    expectedHandler = new URL(getFirebaseAuthHandlerUrl(authDomain));
  } catch {
    return null;
  }

  if (
    parsed.protocol !== expectedHandler.protocol ||
    parsed.hostname.toLowerCase() !== expectedHandler.hostname.toLowerCase() ||
    parsed.pathname !== expectedHandler.pathname
  ) {
    return null;
  }

  const hashText = parsed.hash ? parsed.hash.replace(/^#/, '') : '';
  const queryText = parsed.search ? parsed.search.replace(/^\?/, '') : '';
  const hashParams = new URLSearchParams(hashText);
  const queryParams = new URLSearchParams(queryText);

  const error = hashParams.get('error') || queryParams.get('error') || '';
  const idToken = hashParams.get('id_token') || queryParams.get('id_token') || '';
  const accessToken = hashParams.get('access_token') || queryParams.get('access_token') || '';
  const returnedState = hashParams.get('state') || queryParams.get('state') || '';

  if (error) {
    if (error === 'access_denied') {
      return { matched: true, error: 'auth/popup-closed-by-user' };
    }
    return { matched: true, error: `oauth/${error}` };
  }

  if (!idToken && !accessToken) {
    return { matched: true, pendingHash: true };
  }

  if (expectedState && returnedState !== expectedState) {
    return { matched: true, error: 'auth/invalid-credential' };
  }

  return {
    matched: true,
    idToken,
    accessToken,
  };
}

module.exports = {
  buildGoogleOAuthUrl,
  generateOAuthRandomToken,
  getFirebaseAuthHandlerUrl,
  parseGoogleOAuthCallbackUrl,
};
