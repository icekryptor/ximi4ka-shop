import '@/app/[locale]/design-lab/lab.css'
import { DesignLab } from '@/app/[locale]/design-lab/DesignLab'
import { DESIGN_LAB_BASE } from '../designSystemNav'

export default function AdminDesignLabPage() {
  return <DesignLab basePath={DESIGN_LAB_BASE} />
}
