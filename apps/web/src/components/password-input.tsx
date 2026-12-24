"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState, useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * The native password field with a show/hide control inside it. The control is rendered only after hydration, so without JavaScript
 * there is no dead button. Its name stays "Tampilkan sandi" and `aria-pressed` carries the state; the name must not contain
 * "Kata sandi", the field's own label.
 */
export function PasswordInput({ className, ...props }: Omit<ComponentProps<typeof Input>, "type" | "ref">) {
  const input = useRef<HTMLInputElement>(null);
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const [visible, setVisible] = useState(false);

  // Hidden again on submit, so browsers and password managers never treat the value as ordinary text.
  useEffect(() => {
    const form = input.current?.form;
    const hide = () => setVisible(false);
    form?.addEventListener("submit", hide);
    return () => form?.removeEventListener("submit", hide);
  }, []);

  return (
    <div className="relative">
      <Input {...props} ref={input} type={visible ? "text" : "password"} className={cn("h-11", hydrated && "pr-12 [&::-ms-reveal]:hidden", className)} />
      {hydrated && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute top-0 right-0 size-11 text-muted-foreground"
          aria-label="Tampilkan sandi"
          aria-pressed={visible}
          aria-controls={props.id}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOffIcon aria-hidden="true" /> : <EyeIcon aria-hidden="true" />}
        </Button>
      )}
    </div>
  );
}
