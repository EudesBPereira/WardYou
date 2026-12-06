import { useMemo } from "react";
import { useSession } from "@/stores/session";
import { useChildren } from "@/features/parental/queries";
import { useIncomingSos } from "@/features/sos/queries";
import type { FamilyMapMemberVM } from "@/features/family/queries";
import { FamilyStatusHero } from "./FamilyStatusHero";
import { FirstStepsCard } from "./FirstStepsCard";
import { AwaitingYouCard } from "./AwaitingYouCard";
import { computeHomeStatus, type HomeChild } from "./homeStatus";
import { computeFirstSteps } from "./firstSteps";

interface Props {
  canApprove: boolean;
  hasFamily: boolean;
  /** Todos os membros do mapa (ativos e pendentes), como a home os carrega. */
  allMembers: FamilyMapMemberVM[];
}

/** Responsavel: dados de criancas e pedidos pendentes vem da API parental. */
function GuardianTop(props: Omit<Props, "canApprove">) {
  const { data: children = [] } = useChildren();
  return <TopView {...props} kids={children} showAwaiting />;
}

/** Quem nao e responsavel (ou ainda sem familia) nao tem rotas parentais. */
export function HomeTop({ canApprove, ...rest }: Props) {
  if (canApprove) return <GuardianTop {...rest} />;
  return <TopView {...rest} kids={[]} showAwaiting={false} />;
}

function TopView({
  hasFamily,
  allMembers,
  kids,
  showAwaiting,
}: Omit<Props, "canApprove"> & { kids: HomeChild[]; showAwaiting: boolean }) {
  const myUserId = useSession((s) => s.session?.userId ?? null);
  const { data: incomingSos = [] } = useIncomingSos();

  const status = useMemo(() => {
    const active = allMembers.filter((m) => m.membershipStatus === "active");
    return computeHomeStatus({
      hasFamily,
      myUserId,
      incomingSos,
      members: active.map((m) => ({
        userId: m.userId,
        name: m.name,
        status: m.status,
        lastSeenAt: m.lastSeen || m.locationCapturedAt || null,
      })),
      children: kids,
    });
  }, [hasFamily, myUserId, incomingSos, allMembers, kids]);

  const steps = computeFirstSteps({
    hasFamily,
    otherMembersCount: allMembers.filter((m) => !myUserId || m.userId !== myUserId).length,
    children: kids,
  });
  // Checklist: para quem ainda nao tem familia ou para o responsavel.
  const showSteps = !hasFamily || showAwaiting;

  return (
    <>
      <FamilyStatusHero status={status} />
      {showSteps ? <FirstStepsCard state={steps} userId={myUserId} /> : null}
      {showAwaiting ? <AwaitingYouCard /> : null}
    </>
  );
}
