import {actor,db} from '../../../lib/auth'
import {cookies} from 'next/headers'
export async function GET(){
 const token=(await cookies()).get('nk_live')?.value
 if(!token)return new Response(null,{status:204})
 const a=await actor()
 if(!a)return new Response(null,{status:401})
 const client=db()
 const {data:{user}}=await client.auth.getUser(token)
 if(!user)return new Response(null,{status:401})
 const {data}=await client.from('nk_identity').select('person').eq('person',a.id).eq('uid',user.id).maybeSingle()
 if(!data)return new Response(null,{status:403})
 const until=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString()).exp
 return Response.json({id:a.id,token,until},{headers:{'Cache-Control':'private, no-store'}})
}
