// ConsentType: o enum do dominio legado (ints no banco) + os tipos acrescentados
// em 2026-12 SEM mudar schema -- `Type` e uma coluna Int, entao um valor novo e
// so uma linha nova aqui.
//
// Fica fora do consentService de proposito: familyService precisa destes numeros
// e o consentService importa ROLE/STATUS do familyService. Importar um do outro
// formaria um ciclo que estoura no top-level (TDZ em `new Set([ROLE.admin...])`).
export const CONSENT_TYPE = {
  LocationSharing: 1,
  LiveLocation: 2,
  DataAccess: 3,
  Notifications: 4,
  DeviceStatus: 5,
  BatteryStatus: 6,
  PreciseLocation: 7,
  SosReceive: 8,
  // --- acrescentados na rodada de pre-lancamento (A1) ---
  /** Dados de saude (lembretes de remedio e adesao) do idoso. So o PROPRIO idoso concede. */
  HealthData: 9,
  /** Aceite de Termos de Uso + Politica de Privacidade no cadastro. Version = versao do texto. */
  TermsAndPrivacy: 10,
  /** Declaracao de ano de nascimento no cadastro. Version = o ano ("2012"). So o cadastro grava. */
  AgeDeclaration: 11,
  /** Consentimento parental especifico (ECA Digital / LGPD art. 14). Version = versao do texto.
   *  Gravado em family_consents pelo responsavel que aprova a crianca. */
  ParentalConsent: 12,
  /** Aceite da divulgacao em destaque antes de um pedido de permissao do sistema
   *  (politica de Dados do Usuario da Play). Version = "<kind>:v<versao do texto>",
   *  uma linha ativa POR kind. So POST /consents/disclosures grava -- nao entra no
   *  accept generico, que revogaria os outros kinds. Prova do consentimento e do
   *  controlador (LGPD art. 8 par. 2): o registro no aparelho some ao desinstalar. */
  PermissionDisclosure: 13,
} as const;

/** Divulgacoes em destaque do app (apps/mobile features/disclosure/disclosureRules.ts). */
export const DISCLOSURE_KINDS = [
  "accessibility",
  "usageAccess",
  "backgroundLocation",
  "deviceAdmin",
  "antifurtoDeviceAdmin",
] as const;
export type DisclosureKind = (typeof DISCLOSURE_KINDS)[number];
export type ConsentTypeName = keyof typeof CONSENT_TYPE;

/** Tipos que o usuario pode aceitar/revogar por conta propria em POST /consents/:type/*. */
export const USER_SELF_SERVICE_TYPES = new Set<number>([
  CONSENT_TYPE.LocationSharing,
  CONSENT_TYPE.LiveLocation,
  CONSENT_TYPE.DataAccess,
  CONSENT_TYPE.Notifications,
  CONSENT_TYPE.DeviceStatus,
  CONSENT_TYPE.BatteryStatus,
  CONSENT_TYPE.PreciseLocation,
  CONSENT_TYPE.SosReceive,
  CONSENT_TYPE.HealthData,
  CONSENT_TYPE.TermsAndPrivacy,
]);

/** Tipos que um responsavel pode conceder a uma CRIANCA em nome dela (family_consents). */
export const FAMILY_GRANTABLE_TYPES = new Set<number>([
  CONSENT_TYPE.LocationSharing,
  CONSENT_TYPE.LiveLocation,
  CONSENT_TYPE.DataAccess,
  CONSENT_TYPE.Notifications,
  CONSENT_TYPE.DeviceStatus,
  CONSENT_TYPE.BatteryStatus,
  CONSENT_TYPE.PreciseLocation,
  CONSENT_TYPE.SosReceive,
]);
