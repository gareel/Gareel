import { siOpenrouter } from 'simple-icons'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { Settings } from './api'
import { SignInButton } from './SignIn'

export const OpenRouterLogo = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d={siOpenrouter.path} />
  </svg>
)

type SignInProps = { onSaved: (settings: Settings) => void; onError: (text: string) => void }
export const SignInWithOpenRouter = (props: SignInProps) => (
  <SignInButton path="/openrouter/sign-in" {...props}>
    <OpenRouterLogo />
    Sign in with OpenRouter
  </SignInButton>
)

// Shown once, after signing in: what is free has a limit and a price of another kind.
export const UsingFreeModel = ({ onClose }: { onClose: () => void }) => (
  <>
    <DialogHeader>
      <DialogTitle className="flex items-center gap-2 [&_svg]:size-5">
        <OpenRouterLogo />
        You're using a free model
      </DialogTitle>
      <DialogDescription>
        OpenRouter allows 50 free requests a day, and one task takes several. The company that runs a free model may keep what you send and train on it, so
        don't use it for private files. For other models, buy credits at OpenRouter and switch the models on under Models.
      </DialogDescription>
    </DialogHeader>
    <DialogFooter>
      <Button variant="outline" asChild>
        <a href="https://openrouter.ai/settings/credits" target="_blank" rel="noreferrer">
          Buy credits
        </a>
      </Button>
      <Button onClick={onClose}>Got it</Button>
    </DialogFooter>
  </>
)
