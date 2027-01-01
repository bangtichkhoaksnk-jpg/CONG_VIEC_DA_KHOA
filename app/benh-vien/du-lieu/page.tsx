import {redirect} from 'next/navigation'
import {actor} from '../../../lib/auth'
import Retention from '../../Retention'
export default async function DataPage(){
 const u=await actor()
 if(!u?.admin||u.pending_login)redirect('/benh-vien')
 return <main style={{maxWidth:1220,margin:'0 auto',padding:'24px 3%'}}><a href="/benh-vien">← Trở về quản lý công việc</a><Retention/></main>
}
