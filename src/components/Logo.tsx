export default function Logo({ size = 40, wobble = false }: { size?: number; wobble?: boolean }) {
  return <img src="./logo.svg" width={size} height={size} alt="Indispensapp" className={wobble ? 'wobble' : undefined} />
}
