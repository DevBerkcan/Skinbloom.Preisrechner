import React from "react";
import { signOut } from "next-auth/react";
import { LogOut } from "lucide-react";
import { clearPersonalBrowserData } from "@/hooks/useLocalStorage";

const SignoutButton = () => {
  return (
    <button
      aria-label="Abmelden"
      title="Abmelden"
      className="flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-md border border-main-color text-sm text-main-color hover:bg-main-color/10 transition-colors"
      onClick={() => {
        clearPersonalBrowserData();
        signOut();
      }}
    >
      <LogOut size={16} aria-hidden="true" />
      <span className="hidden sm:inline">Abmelden</span>
    </button>
  );
};

export default SignoutButton;
