// Credenciales temporales de una cuenta de servicio, por suplantación y sin claves descargadas. Va aparte del índice: la
// aplicación no la usa.
import { GoogleAuth, Impersonated, OAuth2Client } from "google-auth-library";

const SCOPE = "https://www.googleapis.com/auth/cloud-platform";
const SERVICE_ACCOUNT = /^[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/;

export type ImpersonationOptions = {
  /** Token de acceso de la persona que suplanta; debe poder crear tokens de esa cuenta. */
  sourceToken: string;
  targetPrincipal: string;
  /** Solo para pruebas: reemplaza la llamada de red. */
  fetchImplementation?: typeof fetch;
};

export type Impersonation = { auth: GoogleAuth; token: () => Promise<string> };

/** `auth` sirve para `createClient`; `token` para las peticiones REST directas. Ninguno imprime ni guarda el token. */
export function impersonate({ sourceToken, targetPrincipal, fetchImplementation }: ImpersonationOptions): Impersonation {
  if (!SERVICE_ACCOUNT.test(targetPrincipal)) throw new Error("La cuenta que se suplanta no es una cuenta de servicio válida");
  const transporterOptions = fetchImplementation === undefined ? {} : { transporterOptions: { fetchImplementation } };
  const sourceClient = new OAuth2Client(transporterOptions);
  sourceClient.setCredentials({ access_token: sourceToken });
  const client = new Impersonated({ sourceClient, targetPrincipal, targetScopes: [SCOPE], lifetime: 3600, ...transporterOptions });
  return {
    auth: new GoogleAuth({ authClient: client }),
    async token() {
      const { token } = await client.getAccessToken();
      if (!token) throw new Error("No se obtuvo el token de la cuenta suplantada");
      return token;
    },
  };
}
