const issuer = process.env.WORKOS_JWT_ISSUER;
const issuerClientId = issuer?.split("/").pop();

export default {
  providers: [
    {
      type: "customJwt",
      issuer,
      jwks: `https://api.workos.com/sso/jwks/${issuerClientId}`,
      algorithm: "RS256",
    },
  ],
};
