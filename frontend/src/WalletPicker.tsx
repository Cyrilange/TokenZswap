import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Link,
  Stack,
} from '@mui/material';
import { RefreshCw, WalletCards } from 'lucide-react';
import type { WalletOption } from './wallets';

/** Presents detected Ethereum wallets and forwards only the user's explicit selection. */
export function WalletPicker({
  open,
  options,
  onClose,
  onRefresh,
  onSelect,
}: {
  open: boolean;
  options: WalletOption[];
  onClose: () => void;
  onRefresh: () => void;
  onSelect: (option: WalletOption) => void;
}) {
  const hasMetaMask = options.some(
    ({ name }) => name.toLowerCase() === 'metamask',
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      aria-labelledby="wallet-picker-title"
      fullWidth
      maxWidth="xs"
    >
      <DialogTitle id="wallet-picker-title">Choose a wallet</DialogTitle>
      <DialogContent>
        {options.length > 0 ? (
          <Stack spacing={1}>
            {options.map((option) => (
              <Button
                key={option.id}
                variant="outlined"
                startIcon={<WalletCards size={18} />}
                onClick={() => onSelect(option)}
                sx={{
                  justifyContent: 'flex-start',
                  py: 1.25,
                  overflowWrap: 'anywhere',
                }}
              >
                {option.name}
              </Button>
            ))}
          </Stack>
        ) : (
          <DialogContentText>
            No Ethereum wallet detected in this tab.
          </DialogContentText>
        )}
        {!hasMetaMask && (
          <DialogContentText sx={{ mt: 2 }}>
            MetaMask is not detected.{' '}
            <Link
              href="https://metamask.io/download/"
              target="_blank"
              rel="noreferrer"
            >
              Install MetaMask
            </Link>{' '}
            or allow the extension to run on this site, then reload the page.
          </DialogContentText>
        )}
        {options.length === 0 && (
          <DialogContentText sx={{ mt: 1 }}>
            <Link
              href="https://trustwallet.com/browser-extension"
              target="_blank"
              rel="noreferrer"
            >
              Install Trust Wallet
            </Link>
          </DialogContentText>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onRefresh} startIcon={<RefreshCw size={15} />}>
          Check again
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </DialogActions>
    </Dialog>
  );
}
