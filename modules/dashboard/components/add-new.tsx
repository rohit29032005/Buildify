
"use client";

// import { createPlayground } from "@/features/playground/actions";
import { Plus } from 'lucide-react'
import Image from "next/image"
import { useRef, useState } from "react"
import { toast } from "sonner";
import dynamic from "next/dynamic";
import { createPlayground } from "../actions";
import { withDeadline } from "@/lib/deadline";

const TemplateSelectingModal = dynamic(() => import("./template-selecting-modal"), { loading: () => <p role="status">Loading templates...</p> });

const AddNewButton = () => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const pending = useRef<{ signature: string; id: string } | null>(null);
  const submitting = useRef(false);


  const handleSubmit = async (data:{
      title: string;
    template: "REACT" | "NEXTJS" | "EXPRESS" | "VUE" | "HONO" | "ANGULAR";
    description?: string;
  })=>{
    if (submitting.current) return false;
    submitting.current = true; setIsSubmitting(true);
    const signature = JSON.stringify(data);
    if (pending.current?.signature !== signature) pending.current = { signature, id: crypto.randomUUID() };

    try {
      const res = await withDeadline(createPlayground({ ...data, requestId: pending.current.id }));
      if ("error" in res) { toast.error(res.error); return false; }
      pending.current = null;
      toast.success("Playground Created successfully")
      setIsModalOpen(false)
      // Navigate with a fresh document after the write is acknowledged. The
      // action also revalidates the dashboard; that render must not race a
      // client-router transition and leave the user on the stale project list.
      window.location.assign(`/playground/${encodeURIComponent(res.id)}`)
      return true;
    } catch {
      toast.error("Creation could not be confirmed. Retry to check the same request, or refresh your dashboard.")
      return false;
    } finally { submitting.current = false; setIsSubmitting(false); }
  }


  return (
    <>
      <div
        role="button" tabIndex={0} aria-label="Create a new playground" aria-haspopup="dialog"
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setIsModalOpen(true); } }}
        onClick={() => setIsModalOpen(true)}
        className="group px-6 py-6 flex flex-row justify-between items-center border rounded-lg bg-muted cursor-pointer 
        transition-all duration-300 ease-in-out
        hover:bg-background hover:border-[#E93F3F] hover:scale-[1.02]
        shadow-[0_2px_10px_rgba(0,0,0,0.08)]
        hover:shadow-[0_10px_30px_rgba(233,63,63,0.15)]"
      >
        <div className="flex flex-row justify-center items-start gap-4">
          <span aria-hidden="true"
            className="flex justify-center items-center bg-white group-hover:bg-[#fff8f8] group-hover:border-[#E93F3F] group-hover:text-[#E93F3F] transition-colors duration-300"
          >
            <Plus size={30} className="transition-transform duration-300 group-hover:rotate-90" />
          </span>
          <div className="flex flex-col">
            <h2 className="text-xl font-bold text-[#e93f3f]">Add New</h2>
            <p className="text-sm text-muted-foreground max-w-[220px]">Create a new playground</p>
          </div>
        </div>

        <div className="relative hidden overflow-hidden sm:block">
          <Image
            src={"/add-new.svg"}
            alt="Create new playground"
            width={150}
            height={150}
            className="transition-transform duration-300 group-hover:scale-110"
          />
        </div>
      </div>
      {isModalOpen && <TemplateSelectingModal
      isOpen={isModalOpen}
      onClose={()=>{ if (!submitting.current) setIsModalOpen(false); }}
      onSubmit={handleSubmit}
      isSubmitting={isSubmitting}
      />}
   
    </>
  )
}

export default AddNewButton
