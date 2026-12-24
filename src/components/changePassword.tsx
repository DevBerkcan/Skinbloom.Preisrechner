import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { KeyRound } from "lucide-react";
import ChangePasswordForm from "./changePasswordForm";

const ChangePassword = () => {
  return (
    <Dialog>
      <DialogTrigger
        aria-label="Passwort ändern"
        title="Passwort ändern"
        className="flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-md border border-main-color text-sm text-main-color hover:bg-main-color/10 transition-colors"
      >
        <KeyRound size={16} aria-hidden="true" />
        <span className="hidden sm:inline">Passwort</span>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Passwort ändern</DialogTitle>
          <DialogDescription>
            Bitte das aktuelle Passwort eingeben und ein neues festlegen.
          </DialogDescription>
        </DialogHeader>
        <ChangePasswordForm />
      </DialogContent>
    </Dialog>
  );
};

export default ChangePassword;
