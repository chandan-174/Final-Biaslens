import { useEffect,useState } from "react";
import { Link,useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { supabase } from "@/lib/supabase";

type Blog={id:string;title:string|null;description:string|null;content:string|null;image:string|null;created_at:string|null};
export default function BlogDetail(){
  const {id}=useParams();
  const [blog,setBlog]=useState<Blog|null>(null);
  const [related,setRelated]=useState<Blog[]>([]);
  const [status,setStatus]=useState<"loading"|"error"|"not-found"|"ready">("loading");
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let active=true;setStatus("loading");setBlog(null);setRelated([]);
    if(!id){setStatus("not-found");return;}
    (async()=>{
      try {
        const result=await supabase.from("blogs").select("id,title,description,content,image,created_at").eq("id",id).maybeSingle();
        if(!active)return;
        if(result.error)throw result.error;
        if(!result.data){setStatus("not-found");return;}
        setBlog(result.data as Blog);setStatus("ready");
        const others=await supabase.from("blogs").select("id,title,description,image,created_at").neq("id",id).order("created_at",{ascending:false}).limit(3);
        if(active&&!others.error)setRelated((others.data??[]) as Blog[]);
      }catch{if(active)setStatus("error");}
    })();
    return()=>{active=false;};
  },[id,refresh]);
  if(status!=="ready"||!blog)return <div className="min-h-screen flex items-center justify-center p-6"><div className="text-center space-y-4">
    <h1 className="text-xl font-semibold">{status==="loading"?"Loading article…":status==="error"?"Article could not be loaded":"Article not found"}</h1>
    {status==="error"&&<button className="text-primary underline" onClick={()=>setRefresh(n=>n+1)}>Retry</button>}
    <div><Link to="/#blog" className="text-primary underline">Return to BiasLens</Link></div>
  </div></div>;
  const date=blog.created_at ? new Date(blog.created_at) : null;
  return <div className="min-h-screen bg-background text-foreground">
    <header className="border-b border-border px-6 py-6"><div className="mx-auto max-w-4xl flex items-center justify-between"><Link to="/" className="font-bold text-lg">BiasLens</Link><Link to="/#blog" className="text-sm text-primary hover:underline">All articles</Link></div></header>
    <main className="max-w-4xl mx-auto px-6 py-12">
      <div className="mb-8"><p className="text-sm text-muted-foreground">Team BiasLens{date&&!Number.isNaN(date.getTime())?" · "+date.toLocaleDateString(undefined,{year:"numeric",month:"long",day:"numeric"}):""}</p>
        <h1 className="font-display text-3xl sm:text-5xl font-extrabold mt-3 break-words">{blog.title||"Untitled article"}</h1>
        {blog.description&&<p className="text-lg text-muted-foreground mt-3">{blog.description}</p>}</div>
      {blog.image&&<img src={blog.image} alt={blog.title??"Article image"} className="rounded-xl max-h-[420px] w-full object-cover mb-8"/>}
      <article className="prose dark:prose-invert max-w-none break-words"><ReactMarkdown remarkPlugins={[remarkGfm]}>{blog.content||"No article text has been published."}</ReactMarkdown></article>
      {related.length>0&&<section className="border-t mt-12 pt-8"><h2 className="font-display font-bold text-xl mb-5">Related articles</h2><div className="grid sm:grid-cols-3 gap-4">{related.map(post=><Link key={post.id} to={`/blog/${post.id}`} className="bg-card border rounded-xl p-4 hover:border-primary"><h3 className="font-semibold">{post.title}</h3><p className="text-sm text-muted-foreground mt-2">{post.description}</p></Link>)}</div></section>}
    </main>
  </div>;
}
