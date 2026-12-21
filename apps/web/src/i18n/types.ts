import type app from "../../public/locales/en/app.json";
import type invite from "../../public/locales/en/invite.json";

type Resources = {
  app: typeof app;
  invite: typeof invite;
};

export type AppNamespace = keyof Resources;

export type TxKeyPath<Ns extends AppNamespace = "app"> = keyof Resources[Ns];
