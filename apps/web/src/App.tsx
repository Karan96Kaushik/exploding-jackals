import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./lib/auth.tsx";
import { ComputerPage } from "./pages/ComputerPage.tsx";
import { HomePage } from "./pages/HomePage.tsx";
import { RoomPage } from "./pages/RoomPage.tsx";

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/computer" element={<ComputerPage />} />
          <Route path="/room/:code" element={<RoomPage />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
