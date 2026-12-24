"use client";

import { AskButton } from "@/components/ask-button";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { CsrfField } from "@/lib/auth-csrf-form";
import { rupiah } from "@/lib/format";
import { FlagIcon } from "lucide-react";
import { disputePaymentAction, respondPaymentAction } from "../actions";

/** The two answers to a transfer a seller recorded. `back`: the commission list to return to; without it the home. */
export const PaymentAnswer = ({ p, back = "" }: { p: { paymentId: number; amountIdr: number; bankReference: string | null }; back?: string }) => (
  // The reason has its own dialog: typing there is no unsaved text of a panel around these buttons.
  <div className="flex flex-wrap items-center gap-2" onInput={(e) => e.stopPropagation()}>
    <form action={respondPaymentAction} aria-label={`Konfirmasi pembayaran #${p.paymentId}`}>
      <CsrfField />
      <input type="hidden" name="paymentId" value={p.paymentId} />
      <input type="hidden" name="outcome" value="confirmed" />
      <input type="hidden" name="back" value={back} />
      <ConfirmSubmit title={`Konfirmasi transfer ${rupiah(p.amountIdr)} diterima?`} message={`Referensi ${p.bankReference}. Tidak bisa diubah.`}>
        Konfirmasi diterima
      </ConfirmSubmit>
    </form>
    <AskButton
      danger
      action={disputePaymentAction.bind(null, p.paymentId, back)}
      label="Sengketakan"
      icon={<FlagIcon />}
      title={`Sengketakan pembayaran #${p.paymentId}?`}
      message="Sengketa tercatat dan dilihat penjual."
      ask={{ name: "reason", label: "Alasan sengketa", placeholder: "Misal: dana belum masuk atau nominal kurang", minLength: 3, maxLength: 300 }}
    />
  </div>
);
