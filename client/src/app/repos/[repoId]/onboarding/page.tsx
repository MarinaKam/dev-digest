import { OnboardingView } from "./_components/OnboardingView";

/* Route: /repos/:repoId/onboarding (Onboarding Tour). Thin route entry — the
   tour and its states live in _components/OnboardingView. */
export default function OnboardingPage() {
  return <OnboardingView />;
}
