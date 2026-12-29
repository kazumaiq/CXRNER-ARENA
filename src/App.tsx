import { MotionConfig } from "motion/react";
import { useEffect } from "react";
import { BrowserRouter, Route, Routes, useNavigate } from "react-router-dom";
import { CelebrationOverlay } from "./components/CelebrationOverlay";
import { CosmicSplash } from "./components/CosmicSplash";
import { CosmicUniverse } from "./components/CosmicUniverse";
import { OnboardingModal } from "./components/OnboardingModal";
import { AppProvider, useApp } from "./lib/appContext";
import { AudioEngineProvider } from "./lib/audioEngine";
import { AdminPage } from "./pages/AdminPage";
import { BattlesPage } from "./pages/BattlesPage";
import { BracketPage } from "./pages/BracketPage";
import { ChallengePage } from "./pages/ChallengePage";
import { CommunityPage } from "./pages/CommunityPage";
import { DropPage } from "./pages/DropPage";
import { FriendChallengePage } from "./pages/FriendChallengePage";
import { HomePage } from "./pages/HomePage";
import { HostPage } from "./pages/HostPage";
import { JudgePage } from "./pages/JudgePage";
import { KingPage } from "./pages/KingPage";
import { MatchPage } from "./pages/MatchPage";
import { ProfilePage } from "./pages/ProfilePage";
import { RankingPage } from "./pages/RankingPage";
import { StagePage } from "./pages/StagePage";
import { SubmitPage } from "./pages/SubmitPage";
import { UserProfilePage } from "./pages/UserProfilePage";

function GlobalOverlays() {
  const { celebration, triggerCelebration, showOnboarding, setShowOnboarding, pendingDeepLink, clearDeepLink } = useApp();
  const navigate = useNavigate();

  useEffect(() => {
    if (!pendingDeepLink) return;
    if (pendingDeepLink.route) {
      navigate(pendingDeepLink.route, { replace: true });
    }
    clearDeepLink();
  }, [pendingDeepLink, clearDeepLink, navigate]);

  return (
    <>
      <CosmicSplash />
      <OnboardingModal open={showOnboarding} onClose={() => setShowOnboarding(false)} />
      <CelebrationOverlay payload={celebration} onDone={() => triggerCelebration(null)} />
    </>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <AudioEngineProvider>
          {/* Single persistent cosmic universe canvas across all routes */}
          <CosmicUniverse />
          <BrowserRouter>
            <GlobalOverlays />
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/battles" element={<BattlesPage />} />
              <Route path="/community" element={<CommunityPage />} />
              <Route path="/match/:matchId" element={<MatchPage />} />
              <Route path="/challenge-invite/:code" element={<FriendChallengePage />} />
              <Route path="/bracket/:eventId" element={<BracketPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/host" element={<HostPage />} />
              <Route path="/stage/:eventId" element={<StagePage />} />
              <Route path="/submit" element={<SubmitPage mode="form" />} />
              <Route path="/my-submissions" element={<SubmitPage mode="mine" />} />
              <Route path="/judge" element={<JudgePage />} />
              <Route path="/king" element={<KingPage />} />
              <Route path="/challenge" element={<ChallengePage />} />
              <Route path="/ranking" element={<RankingPage />} />
              <Route path="/drop" element={<DropPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/u/:userId" element={<UserProfilePage />} />
              <Route path="*" element={<HomePage />} />
            </Routes>
          </BrowserRouter>
        </AudioEngineProvider>
      </AppProvider>
    </MotionConfig>
  );
}
