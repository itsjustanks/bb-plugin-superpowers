import {
  experimental_Icon as BbIcon,
  type ExperimentalIconProps,
} from "@get-bb/plugin-sdk/app";

export type IconName = string;
export type IconProps = ExperimentalIconProps;
// Preserve the original saved profile name. BB 0.52 has no Sparkles icon.
export const sparkleIcon = "superpowers/sparkles";
export function Icon({ name, ...props }: IconProps) {
  return <BbIcon name={name === "Sparkles" ? sparkleIcon : name} {...props} />;
}

export function Sparkles({ className }: { className?: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinejoin="round" strokeLinecap="round" className={className} aria-hidden="true">
    <path d="M10 4c1.3 6.2 2.8 7.7 8 9-5.2 1.3-6.7 2.8-8 9-1.3-6.2-2.8-7.7-8-9 5.2-1.3 6.7-2.8 8-9Z" />
    <path d="M18 2v6m-3-3h6m-1 12v4m-2-2h4" />
  </svg>;
}
