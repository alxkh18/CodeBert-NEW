import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import Auth from "./pages/Auth";
import SubmitCode from "./pages/SubmitCode";
import SubmissionHistory from "./pages/SubmissionHistory";
import Analytics from "./pages/Analytics";
import BulkUpload from "./pages/BulkUpload";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

function ProtectedRoute({ children, requiredRole }: { children: React.ReactNode; requiredRole?: string }) {
  const { user, role, loading } = useAuth();
  if (loading) return <div className="flex h-screen items-center justify-center text-muted-foreground">Loading...</div>;
  if (!user) return <Navigate to="/auth" replace />;
  // Wait for role to be fetched before checking required role
  if (requiredRole && role === null) return <div className="flex h-screen items-center justify-center text-muted-foreground">Loading...</div>;
  if (requiredRole && role !== requiredRole) return <Navigate to="/submit" replace />;
  return <>{children}</>;
}

function AppRoutes() {
  const { user, loading } = useAuth();
  if (loading) return <div className="flex h-screen items-center justify-center text-muted-foreground">Loading...</div>;

  return (
    <Routes>
      <Route path="/auth" element={user ? <Navigate to="/submit" replace /> : <Auth />} />
      <Route path="/" element={<Navigate to="/submit" replace />} />
      <Route path="/submit" element={<ProtectedRoute><SubmitCode /></ProtectedRoute>} />
      <Route path="/history" element={<ProtectedRoute><SubmissionHistory /></ProtectedRoute>} />
      <Route path="/students" element={<ProtectedRoute requiredRole="faculty"><SubmissionHistory /></ProtectedRoute>} />
      <Route path="/analytics" element={<ProtectedRoute requiredRole="faculty"><Analytics /></ProtectedRoute>} />
      <Route path="/bulk-upload" element={<ProtectedRoute requiredRole="faculty"><BulkUpload /></ProtectedRoute>} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
