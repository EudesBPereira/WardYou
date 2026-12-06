// Enums de papel/status de membro (ints no banco, valores do EF legado).
// Em arquivo proprio para libs puras poderem usa-los sem puxar o prisma.
export const ROLE = { admin: 0, guardian: 1, member: 2, child: 3, elder: 4, dependent: 5 } as const;
export const ROLE_NAMES: Record<number, keyof typeof ROLE> = {
  0: "admin",
  1: "guardian",
  2: "member",
  3: "child",
  4: "elder",
  5: "dependent",
};
export const STATUS = { pendingInvite: 0, active: 1, disabled: 2 } as const;
export const LINK_TYPE = { accountLinked: 1, managedProfile: 2, pendingInvite: 3 } as const;
