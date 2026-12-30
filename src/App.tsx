import { ThemeProvider } from "next-themes";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import AppLayout from "@/components/AppLayout";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BlockProvider } from "./contexts/BlockContext";
import { ChatNotificationProvider } from "./contexts/ChatNotificationContext";
import { ContactProvider } from "./contexts/ContactContext";
import { GroupProvider } from "./contexts/GroupContext";
import { IncomingCallProvider } from "./contexts/IncomingCallContext";
import { MuteProvider } from "./contexts/MuteContext";
import { SocketProvider } from "./contexts/SocketContext";
import Call from "./pages/Call";
import Chat from "./pages/Chat";
import Dashboard from "./pages/Dashboard";
import ForgotPassword from "./pages/ForgotPassword";
import GroupChat from "./pages/GroupChat";
import History from "./pages/History";
import Login from "./pages/Login";
import { MessagesLayout, NoChatSelected } from "./pages/Messages";
import NotFound from "./pages/NotFound";
import Register from "./pages/Register";
import ResetPassword from "./pages/ResetPassword";
import Settings from "./pages/Settings";
import { authService } from "./services/auth";

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  return authService.isAuthenticated() ? children : <Navigate to="/" replace />;
};

// Signed-in users do not need the sign in and sign up pages
const GuestRoute = ({ children }: { children: React.ReactNode }) => {
  return authService.isAuthenticated() ? (
    <Navigate to="/dashboard" replace />
  ) : (
    children
  );
};

const App = () => (
  <ThemeProvider attribute="class" defaultTheme="system">
    <TooltipProvider delayDuration={400}>
      <BrowserRouter>
        <SocketProvider>
          <BlockProvider>
            <ContactProvider>
              <IncomingCallProvider>
                <MuteProvider>
                  <GroupProvider>
                    <ChatNotificationProvider>
                      <Routes>
                        <Route
                          path="/"
                          element={
                            <GuestRoute>
                              <Login />
                            </GuestRoute>
                          }
                        />
                        <Route
                          path="/register"
                          element={
                            <GuestRoute>
                              <Register />
                            </GuestRoute>
                          }
                        />
                        <Route
                          path="/forgot-password"
                          element={
                            <GuestRoute>
                              <ForgotPassword />
                            </GuestRoute>
                          }
                        />
                        <Route
                          path="/reset-password"
                          element={<ResetPassword />}
                        />
                        <Route
                          element={
                            <ProtectedRoute>
                              <AppLayout />
                            </ProtectedRoute>
                          }
                        >
                          <Route path="/dashboard" element={<Dashboard />} />
                          <Route element={<MessagesLayout />}>
                            <Route
                              path="/messages"
                              element={<NoChatSelected />}
                            />
                            <Route path="/chat" element={<Chat />} />
                            <Route path="/group" element={<GroupChat />} />
                          </Route>
                          <Route path="/history" element={<History />} />
                          <Route path="/settings" element={<Settings />} />
                        </Route>
                        <Route
                          path="/call"
                          element={
                            <ProtectedRoute>
                              <Call />
                            </ProtectedRoute>
                          }
                        />
                        <Route path="*" element={<NotFound />} />
                      </Routes>
                    </ChatNotificationProvider>
                  </GroupProvider>
                </MuteProvider>
              </IncomingCallProvider>
            </ContactProvider>
          </BlockProvider>
        </SocketProvider>
      </BrowserRouter>
      <Toaster />
    </TooltipProvider>
  </ThemeProvider>
);

export default App;
