
import Link from "next/link"
import Image from "next/image"

const AddRepo = () => {
  return (
    <div
      className="px-6 py-6 flex flex-row justify-between items-center border rounded-lg bg-muted"
    >
      <div className="flex flex-row justify-center items-start gap-4">
        <div className="flex flex-col">
          <h2 className="text-xl font-bold">Repository import</h2>
          <p className="text-sm text-muted-foreground max-w-[220px]">Not available yet. Start with a template or import an editor draft.</p>
          <Link href="/help" className="mt-2 text-sm underline">Import and recovery help</Link>
        </div>
      </div>

      <div className="relative hidden overflow-hidden sm:block">
        <Image
          src={"/github.svg"}
          alt="Open GitHub repository"
          width={150}
          height={150}
          className="transition-transform duration-300 group-hover:scale-110"
        />
      </div>
    </div>
  )
}

export default AddRepo


