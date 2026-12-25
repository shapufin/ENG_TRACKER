import { useNavigate } from "react-router-dom";
import { beforeSignOut } from "@/lib/leaveGuard";
import { useAuth } from "./useAuth";

export const useLogout = () => {
  const { requestLogout } = useAuth();
  const navigate = useNavigate();
  return () => beforeSignOut(() => requestLogout(() => navigate("/login")));
};
