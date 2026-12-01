import '@/app/[locale]/design-lab/lab.css'
import { SchemeLab } from '@/app/[locale]/design-lab/schemes/SchemeLab'
import { DESIGN_LAB_BASE } from '../../designSystemNav'

export default function AdminSchemeLabPage() {
  return <SchemeLab basePath={DESIGN_LAB_BASE} />
}
