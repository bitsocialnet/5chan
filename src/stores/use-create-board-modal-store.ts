import { create } from 'zustand';

interface CreateBoardModalState {
  showModal: boolean;
  /** The directory the new board competes for, when the modal opens from that directory. */
  directoryCode?: string;
  openCreateBoardModal: (directoryCode?: string) => void;
  closeCreateBoardModal: () => void;
}

const useCreateBoardModalStore = create<CreateBoardModalState>((set) => ({
  showModal: false,
  directoryCode: undefined,

  openCreateBoardModal: (directoryCode) => {
    set({
      showModal: true,
      directoryCode,
    });
  },

  closeCreateBoardModal: () => {
    set({
      showModal: false,
      directoryCode: undefined,
    });
  },
}));

export default useCreateBoardModalStore;
