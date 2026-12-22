"use client";
import { useState } from "react";
import { Copy, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { BoardItem } from "@/domain/board";
import { brokerMessage, whatsappNumber, whatsappUrl } from "@/domain/broker";
import { confirmSentToBroker } from "@/server/actions/tracking";
import { useAction } from "./use-action";

const PHONE_KEY = "radar:corretor";
type Props = { open: boolean; onOpenChange: (open: boolean) => void; items: BoardItem[]; onSent: () => void };

/** Builds the WhatsApp message. Nothing is marked as sent until the owner says it was. */
export function BrokerDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Mandar para o corretor</DialogTitle>
          <DialogDescription>Confira e edite o texto. O Radar não envia nada sozinho.</DialogDescription>
        </DialogHeader>
        <BrokerForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function savedPhone(): string {
  try {
    return localStorage.getItem(PHONE_KEY) ?? "";
  } catch {
    return "";
  }
}

function BrokerForm({ items, onSent, onOpenChange }: Props) {
  const [text, setText] = useState(() => brokerMessage(items));
  const [phone, setPhone] = useState(savedPhone);
  const { pending, run } = useAction();
  const number = whatsappNumber(phone);
  const badPhone = phone.trim() !== "" && !number;
  const remember = () => {
    try {
      localStorage.setItem(PHONE_KEY, phone.trim());
    } catch {
      // Storage blocked: the number is just not remembered.
    }
  };
  const copy = () => void navigator.clipboard.writeText(text).then(() => toast.success("Mensagem copiada."), () => toast.error("Não foi possível copiar. Selecione o texto e copie."));
  return (
    <div className="space-y-3">
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={12} aria-label="Mensagem" className="max-h-[45dvh] text-sm" />
      <div className="space-y-1.5">
        <Label htmlFor="broker-phone">WhatsApp do corretor (opcional)</Label>
        <Input id="broker-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(31) 99999-9999" aria-invalid={badPhone} />
        <p className="text-xs text-muted-foreground">{badPhone ? "Número incompleto: use DDD e número." : "Sem número, o WhatsApp pergunta para quem enviar. Ele fica salvo só neste aparelho."}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-9" onClick={copy}><Copy /> Copiar texto</Button>
        {badPhone || !text.trim() ? (
          <Button type="button" className="h-9" disabled><MessageCircle /> Abrir no WhatsApp</Button>
        ) : (
          <Button asChild className="h-9"><a href={whatsappUrl(text, number)} target="_blank" rel="noopener noreferrer" onClick={remember}><MessageCircle /> Abrir no WhatsApp</a></Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <p className="text-xs text-muted-foreground">Depois de enviar, confirme para registrar a data.</p>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => run(() => confirmSentToBroker(items.map((i) => i.id)), (n) => (n === 1 ? "1 imóvel marcado como enviado." : `${n} imóveis marcados como enviados.`), () => { onOpenChange(false); onSent(); })}>Já enviei</Button>
      </div>
    </div>
  );
}
