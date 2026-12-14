import { createInternalNeonAuth } from '@neon/auth';

let authInstance = null;

export function createReportAuth(authUrl) {
  if (!authInstance) authInstance = createInternalNeonAuth(authUrl);
  return {
    client: authInstance.adapter,
    token: () => authInstance.getJWTToken()
  };
}
