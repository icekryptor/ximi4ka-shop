import '@/app/[locale]/design-lab/lab.css'
import { BackgroundLab } from '@/app/[locale]/design-lab/backgrounds/BackgroundLab'
import { DESIGN_LAB_BASE } from '../../designSystemNav'

export default function AdminBackgroundLabPage() {
  return <BackgroundLab basePath={DESIGN_LAB_BASE} />
}
